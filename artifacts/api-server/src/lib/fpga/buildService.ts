import { randomUUID } from "node:crypto";
import { db, chipProjectsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { FpgaBuild, FpgaBuildInput } from "@workspace/api-zod";
import { decryptJson, encryptJson } from "../crypto";
import { deleteBuildFiles, saveBuildFiles } from "./artifactStore";
import { HOLD_LIMIT, runFpgaPipeline, TARGET, validateBuild } from "./pipeline";
import { recordBuildStart, recordBuildFinish } from "../billing/store";

// One isolated hardware build at a time per API process. Database row locking
// also prevents two simultaneous builds for the same project across instances.
const active = new Map<string, FpgaBuild>();
const STALE_MS = 6 * 60_000;

export function buildIsStale(build: FpgaBuild) {
  return build.status === "running" && Date.now() - Date.parse(build.startedAt) > STALE_MS;
}

async function persist(projectId: number, build: FpgaBuild) {
  await db.update(chipProjectsTable).set({ encryptedFpgaBuild: encryptJson(build) })
    .where(eq(chipProjectsTable.id, projectId));
}

export async function startBuild(projectId: number, userId: string, input: FpgaBuildInput): Promise<FpgaBuild> {
  validateBuild(input);
  if (active.size) throw new Error("A build is already running. Try again after it finishes.");
  const build: FpgaBuild = {
    id: randomUUID(), status: "running", mode: input.mode, target: TARGET,
    stages: [], timingSummary: "Timing has not run.", holdStatus: HOLD_LIMIT,
    files: [], startedAt: new Date().toISOString(), finishedAt: null,
  };
  // Reserve before awaiting a transaction so simultaneous requests cannot race.
  active.set(build.id, build);
  let previousBuildId: string | null = null;
  try {
    await recordBuildStart(userId, build.id);
    await db.transaction(async (tx) => {
      const [project] = await tx.select().from(chipProjectsTable).where(eq(chipProjectsTable.id, projectId)).for("update");
      if (!project || project.ownerId !== userId) throw new Error("Project is unavailable.");
      const previous = project.encryptedFpgaBuild ? decryptJson<FpgaBuild>(project.encryptedFpgaBuild) : null;
      if (previous?.status === "running" && !buildIsStale(previous)) {
        throw new Error("A build is already running. Try again after it finishes.");
      }
      previousBuildId = previous?.id ?? null;
      await tx.update(chipProjectsTable).set({ encryptedFpgaBuild: encryptJson(build) })
        .where(eq(chipProjectsTable.id, projectId));
    });
  } catch (error) {
    await recordBuildFinish(userId, build.id, { status: "rejected", runtimeMs: 0, stages: [] }).catch(() => {});
    active.delete(build.id); throw error;
  }
  void (async () => {
    try {
      const files = await runFpgaPipeline(input, build, () => persist(projectId, build));
      await saveBuildFiles(projectId, build.id, files, userId);
      // The UI retains only the latest build, so do not accumulate inaccessible
      // historical source files or binary artifacts indefinitely.
      if (previousBuildId) await deleteBuildFiles(projectId, previousBuildId);
    } catch {
      build.status = "failed";
      build.files = [];
      build.finishedAt = new Date().toISOString();
      build.stages.push({ name: "Build or private artifact storage", status: "failed",
        log: "The build or encrypted artifact save could not finish. No downloadable bitstream is available; retry the build.", durationMs: 0 });
    } finally {
      try { await persist(projectId, build); } catch { /* Never log HDL or database payloads. Stale builds become failed on retrieval. */ }
      await recordBuildFinish(userId, build.id, {
        status: build.status, runtimeMs: Date.now() - Date.parse(build.startedAt),
        stages: build.stages.map(s => ({ name: s.name, durationMs: s.durationMs })),
      }).catch(() => { /* Reservation remains retained if accounting is unavailable. */ });
      active.delete(build.id);
    }
  })();
  return structuredClone(build);
}
