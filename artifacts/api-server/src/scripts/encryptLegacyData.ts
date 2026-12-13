/**
 * Backfill legacy plaintext using the existing encryption secret.
 * Safe to repeat. Never prints content, account identifiers, or ciphertext.
 * Run with: pnpm --filter @workspace/scripts exec tsx ../artifacts/api-server/src/scripts/encryptLegacyData.ts
 * Do not rotate SESSION_SECRET during this migration.
 */
import { db, pool, chipProjectsTable, chipProjectVersionsTable, chipChatMessagesTable } from "@workspace/db";
import { eq, gt } from "drizzle-orm";
import { encryptText, isEncryptedText } from "../lib/crypto";

async function run() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Run this migration through an explicitly approved production maintenance procedure.");
  }
  let updated = 0;
  // Transactional row locks avoid overwriting concurrent edits. Batches limit
  // memory and lock duration. New rows are already encrypted by the API.
  for (const table of [chipProjectsTable, chipProjectVersionsTable, chipChatMessagesTable]) {
    let lastId = 0;
    while (true) {
      const batch = await db.transaction(async (tx) => {
        const rows = await tx.select().from(table).where(gt(table.id, lastId))
          .orderBy(table.id).limit(100).for("update");
        for (const row of rows) {
          const fields: Record<string, string | null> = {};
          for (const key of ["name", "description", "label", "changeNote", "content"] as const) {
            if (key in row) {
              const value = (row as unknown as Record<string, string | null>)[key];
              if (!isEncryptedText(value)) fields[key] = encryptText(value);
            }
          }
          if (Object.keys(fields).length) {
            await tx.update(table).set(fields).where(eq(table.id, row.id));
            updated++;
          }
        }
        return rows;
      });
      if (!batch.length) break;
      lastId = batch[batch.length - 1]!.id;
    }
  }
  // Counts only; no customer data in output.
  process.stdout.write(`Legacy encryption backfill complete: ${updated} rows updated.\n`);
}

run().catch(() => {
  process.stderr.write("Encryption backfill failed. No content logged. Completed batches remain encrypted; rerunning is safe.\n");
  process.exitCode = 1;
}).finally(() => pool.end());
