import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Request, Response, RequestHandler } from "express";
import { db, pool, usageSettingsTable as configs } from "@workspace/db";
import { eq } from "drizzle-orm";
import router from "../../routes/billing";
import { owner, settings } from "./store";

// Development-only service/handler check, not browser evidence or an auth
// bypass. Verify the real creator first; never grant a test exemption. Run only
// against development, with no simultaneous configuration edits.
if (process.env.NODE_ENV === "production") throw new Error("Development check only.");
const userId = process.argv[2];
if (!userId) throw new Error("Pass the existing verified owner ID; never a token.");
await owner(userId);
const original = await settings();
assert.equal(original.policy.enabled, false, "Do not run this check with live usage billing.");
async function invoke(method: string, path: string, body?: unknown, params?: Record<string, string>) {
  const stack = (router as unknown as { stack: { route?: { path: string; methods: Record<string, boolean>; stack: { handle: RequestHandler }[] } }[] }).stack;
  const route = stack.find(l => l.route?.path === path && l.route.methods[method])?.route;
  assert.ok(route, `${method} ${path}`);
  let value: unknown;
  const response = {
    json: (v: unknown) => { value = v; return response; },
    status: (_code: number) => response,
    end: () => response,
  } as unknown as Response;
  await route.stack[0]!.handle({ userId, body, params } as unknown as Request, response,
    error => { if (error) throw error; });
  return value as Record<string, unknown>;
}
try {
  const finance = await invoke("get", "/owner/finances");
  assert.equal((finance.forecasts as unknown[]).length, 6);
  assert.equal((finance.catalog as { ready: boolean }).ready, false);
  await invoke("put", "/owner/finances/settings", {
    scenario: { ...original.scenario, applePercent: original.scenario.applePercent === 30 ? 15 : 30 },
  });
  assert.notEqual((await settings()).scenario.applePercent, original.scenario.applePercent);
  const id = randomUUID();
  await invoke("post", "/owner/finances/expenses", { id, date: new Date().toISOString().slice(0, 10),
    category: "hosting", cents: 123, note: "Temporary development route verification" });
  assert.ok((await settings()).expenses.some(e => e.id === id));
  await invoke("delete", "/owner/finances/expenses/:expenseId", undefined, { expenseId: id });
  assert.ok(!(await settings()).expenses.some(e => e.id === id));
  process.stdout.write(JSON.stringify({ ownerVerified: true, aggregateQuery: true, sixForecasts: true,
    scenarioPersistence: true, expenseCreateDelete: true, evidence: "service handlers, not browser" }));
} finally {
  await db.update(configs).set({ data: original }).where(eq(configs.id, "billing"));
  await pool.end();
}
