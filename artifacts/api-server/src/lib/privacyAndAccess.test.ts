import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { once } from "node:events";
import { encryptText, decryptText, encryptJson, decryptJson } from "./crypto";
import { redactSensitiveText, preparePrivateRequest } from "./aiPrivacy";
import { hasPaidSubscription, type VerifiedSubscription } from "./paidAccess";
import { createPaidAccessMiddleware } from "../middlewares/requirePaidAccess";

const paid: VerifiedSubscription = {
  gives_access: true, environment: "production", store: "app_store", status: "active",
  entitlements: { items: [{ lookup_key: "pro" }] },
};

test("only a verified production paid subscription grants ordinary access", () => {
  assert.equal(hasPaidSubscription([paid]), true);
  assert.equal(hasPaidSubscription([{ ...paid, status: "in_grace_period" }]), true);
  for (const change of [
    { environment: "sandbox" }, { store: "test_store" }, { store: "promotional" },
    { gives_access: false }, { status: "expired" }, { status: "trialing" },
    { entitlements: { items: [{ lookup_key: "different" }] } },
  ]) assert.equal(hasPaidSubscription([{ ...paid, ...change }]), false);
  assert.equal(hasPaidSubscription([]), false);
});

test("chat/metadata encryption round-trips, randomizes, and rejects tampering", () => {
  const text = "Confidential project notes";
  const a = encryptText(text);
  assert.notEqual(a, text);
  assert.notEqual(a, encryptText(text));
  assert.equal(decryptText(a), text);
  assert.equal(decryptText("Legacy readable content"), "Legacy readable content");
  assert.equal(decryptText(null), null);
  const raw = Buffer.from(encryptJson({ text }), "base64");
  raw[raw.length - 1] ^= 1;
  assert.throws(() => decryptJson(raw.toString("base64")));
});

test("AI requests strip recognizable identifiers and credentials without changing chip logic", () => {
  const source = "contact private@example.test password=hiddenvalue Bearer abc123456789secret sk-proj-123456789abcdefghijklmnop module counter(input clk);";
  const cleaned = redactSensitiveText(source);
  for (const value of ["private@example.test", "hiddenvalue", "abc123456789secret", "sk-proj-123456789abcdefghijklmnop"]) {
    assert.equal(cleaned.includes(value), false);
  }
  assert.equal(cleaned.includes("module counter(input clk);"), true);
  assert.equal(redactSensitiveText('{"api_key":"privatekeyvalue","width":32}').includes("privatekeyvalue"), false);
  assert.equal(redactSensitiveText("-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----").includes("secret"), false);
  const request = preparePrivateRequest({
    model: "unused-test-model", user: "account-identifier", metadata: { email: "private@example.test" },
    store: true, messages: [{ role: "user", content: source }],
  });
  assert.equal(request.store, false);
  assert.equal(request.user, undefined);
  assert.equal(request.metadata, undefined);
  assert.throws(() => preparePrivateRequest({
    model: "unused-test-model", messages: [{ role: "user", content: "x".repeat(200_001) }],
  }));
});

test("server gate rejects forged client paid flags, expired access, missing auth, and outages", async () => {
  const app = express();
  let verifiedUser = "";
  app.use(express.json());
  app.use((req, _res, next) => {
    req.userId = req.headers["x-test-user"] as string | undefined;
    req.log = { warn() {} } as unknown as typeof req.log;
    next();
  });
  app.use(createPaidAccessMiddleware(async (userId) => {
    verifiedUser = userId;
    if (userId === "outage") throw new Error("private provider payload");
    return { subscribed: userId === "paid", complimentaryAccess: userId === "creator" };
  }));
  app.all("/{*path}", (_req, res) => { res.json({ ok: true }); });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    for (const [user, expected] of [["", 401], ["unpaid", 402], ["expired", 402], ["outage", 503], ["paid", 200], ["creator", 200]] as const) {
      const response = await fetch(`${base}/projects/1/chat?subscribed=true`, {
        method: "POST", headers: { "content-type": "application/json", "x-test-user": user },
        body: JSON.stringify({ subscribed: true, userId: "paid", complimentaryAccess: true }),
      });
      assert.equal(response.status, expected);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal((await response.text()).includes("private provider payload"), false);
      if (user) assert.equal(verifiedUser, user);
    }
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
});
