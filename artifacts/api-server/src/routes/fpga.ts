import { Router } from "express";
import {
  StartFpgaBuildBody, StartFpgaBuildParams, GetFpgaBuildParams, GetFpgaBuildFileParams,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { requirePaidAccess } from "../middlewares/requirePaidAccess";
import { requestLimits } from "../middlewares/requestLimits";
import { loadOwnedProject } from "../lib/projectStore";
import { decryptJson } from "../lib/crypto";
import type { FpgaBuild } from "@workspace/api-zod";
import { buildIsStale, startBuild } from "../lib/fpga/buildService";
import { LIMITS, TARGET, validateBuild } from "../lib/fpga/pipeline";
import { isolationAvailable } from "../lib/fpga/sandbox";
import { loadBuildFiles } from "../lib/fpga/artifactStore";
import { BillingError } from "../lib/billing/domain";
import { storageMutation } from "../lib/billing/store";

const router = Router();
router.use(requireAuth, requestLimits(120, 60_000), requirePaidAccess);

router.get("/fpga/toolchain", async (_req, res) => {
  res.json({ available: await isolationAvailable(), target: TARGET,
    tools: ["Yosys", "GHDL", "Icarus Verilog", "nextpnr-ice40", "Project IceStorm"],
    limitations: LIMITS });
});

router.post("/projects/:id/fpga-builds", requestLimits(5, 60_000), async (req, res) => {
  const { id } = StartFpgaBuildParams.parse(req.params);
  const input = StartFpgaBuildBody.parse(req.body);
  const owned = await loadOwnedProject(id, req.userId!);
  if (!owned.ok) { res.status(owned.status).json({ error: owned.error }); return; }
  // Safety-locked projects cannot use a hardware build to bypass their lock.
  if (owned.project.locked) { res.status(403).json({ error: "This project is locked." }); return; }
  try { validateBuild(input); }
  catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : "Invalid build input." }); return; }
  if (!await isolationAvailable()) {
    res.status(503).json({ error: "The secure open-source toolchain is unavailable. Hardware compilation is disabled." });
    return;
  }
  try { res.status(202).json(await startBuild(id, req.userId!, input)); }
  catch (error) {
    if (error instanceof BillingError) throw error;
    res.status(409).json({ error: "A build is already running or this project is unavailable. Please retry later." });
  }
});

router.get("/projects/:id/fpga-builds/:buildId", async (req, res) => {
  const { id, buildId } = GetFpgaBuildParams.parse(req.params);
  const owned = await loadOwnedProject(id, req.userId!);
  if (!owned.ok) { res.status(owned.status).json({ error: owned.error }); return; }
  const build = owned.project.encryptedFpgaBuild ? decryptJson<FpgaBuild>(owned.project.encryptedFpgaBuild) : null;
  if (!build || build.id !== buildId) { res.status(404).json({ error: "Build not found. Only the latest build is retained in this project." }); return; }
  if (buildIsStale(build)) {
    res.json({ ...build, status: "failed", files: [], finishedAt: new Date().toISOString(),
      stages: [...build.stages, { name: "Build interrupted", status: "failed", log: "The build was interrupted or exceeded its lifetime. Start a new build.", durationMs: 0 }] });
    return;
  }
  res.json(build);
});

router.get("/projects/:id/fpga-builds/:buildId/files/:fileName", async (req, res) => {
  const { id, buildId, fileName } = GetFpgaBuildFileParams.parse(req.params);
  const owned = await loadOwnedProject(id, req.userId!);
  if (!owned.ok) { res.status(owned.status).json({ error: owned.error }); return; }
  const build = owned.project.encryptedFpgaBuild ? decryptJson<FpgaBuild>(owned.project.encryptedFpgaBuild) : null;
  if (!build || build.id !== buildId || build.status === "running" || !build.files.includes(fileName)) {
    res.status(404).json({ error: "Build file not found." }); return;
  }
  try {
    const files = await loadBuildFiles(id, buildId);
    const file = files.find((item) => item.fileName === fileName);
    if (!file) { res.status(404).json({ error: "Build file not found." }); return; }
    // The JSON/base64 payload is what traverses this response, not just the raw
    // binary size. Conservative accounting also covers repeated downloads.
    await storageMutation(req.userId!, Buffer.byteLength(JSON.stringify(file)), "download");
    res.json(file);
  } catch (error) {
    if (error instanceof BillingError) throw error;
    res.status(503).json({ error: "The private build file could not be loaded. Please retry." });
  }
});

export default router;
