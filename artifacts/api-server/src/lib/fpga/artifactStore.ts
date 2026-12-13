import { Storage } from "@google-cloud/storage";
import type { FpgaBuildFile } from "@workspace/api-zod";
import { decryptJson, encryptJson } from "../crypto";
import { storageMutation } from "../billing/store";
import { db, chipProjectsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: "http://127.0.0.1:1106/token",
    type: "external_account",
    credential_source: {
      url: "http://127.0.0.1:1106/credential",
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

function buildObject(projectId: number, buildId: string) {
  const root = process.env.PRIVATE_OBJECT_DIR;
  if (!root || !/^[a-f0-9-]{36}$/.test(buildId)) throw new Error("Private build storage is unavailable.");
  const [bucket, ...prefix] = root.replace(/^\/+/, "").split("/");
  if (!bucket) throw new Error("Private build storage is unavailable.");
  // No public path, public ACL, signed URL, or original filename is exposed.
  return storage.bucket(bucket).file([...prefix, "fpga", String(projectId), `${buildId}.enc`].join("/"));
}

export async function saveBuildFiles(projectId: number, buildId: string, files: FpgaBuildFile[], userId: string) {
  const encrypted = encryptJson(files);
  const bytes = Buffer.byteLength(encrypted, "utf8");
  await storageMutation(userId, bytes, "reserve", buildId);
  try {
    await buildObject(projectId, buildId).save(encrypted, {
      resumable: false, timeout: 45_000,
      metadata: { contentType: "application/octet-stream", cacheControl: "private, no-store",
        metadata: { accountedBytes: String(bytes) } },
    });
  } catch (error) {
    // Upload errors may be ambiguous; retain the reservation for owner review
    // rather than silently permitting another full artifact allocation.
    throw error;
  }
  await storageMutation(userId, bytes, "commit", buildId);
}

export async function loadBuildFiles(projectId: number, buildId: string): Promise<FpgaBuildFile[]> {
  const [bytes] = await buildObject(projectId, buildId).download();
  return decryptJson<FpgaBuildFile[]>(bytes.toString("utf8"));
}

export async function deleteBuildFiles(projectId: number, buildId: string) {
  const object = buildObject(projectId, buildId);
  const [project] = await db.select({ owner: chipProjectsTable.ownerId }).from(chipProjectsTable).where(eq(chipProjectsTable.id, projectId));
  let accounted = 0;
  try {
    const [metadata] = await object.getMetadata();
    accounted = Number(metadata.metadata?.accountedBytes ?? 0);
  } catch (error) {
    if ((error as { code?: number }).code !== 404) throw error;
  }
  await object.delete({ ignoreNotFound: true });
  if (project && Number.isSafeInteger(accounted) && accounted > 0) await storageMutation(project.owner, accounted, "delete", buildId);
}

export async function deleteProjectBuildFiles(projectId: number) {
  if (!process.env.PRIVATE_OBJECT_DIR) return;
  const object = buildObject(projectId, "00000000-0000-4000-8000-000000000000");
  const prefix = object.name.slice(0, object.name.lastIndexOf("/") + 1);
  const [files] = await storage.bucket(object.bucket.name).getFiles({ prefix });
  for (const file of files) {
    const id = file.name.slice(file.name.lastIndexOf("/") + 1).replace(/\.enc$/, "");
    await deleteBuildFiles(projectId, id);
  }
}
