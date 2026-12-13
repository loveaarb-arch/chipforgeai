import { z } from "zod/v4";

const eventSchema = z.union([
  z.object({ event: z.object({ type: z.literal("TEST") }) }),
  z.object({
    event: z.object({
      type: z.string().optional(),
      app_user_id: z.string().min(1).max(200),
    }),
  }),
]);

/** Call only after webhook authentication and rate limiting. */
export async function processRevenueCatEvent(
  payload: unknown,
  reconcile: (userId: string) => Promise<unknown>,
): Promise<{ received: true; test?: true }> {
  const { event } = eventSchema.parse(payload);
  // Dashboard tests use synthetic identities that do not exist in Clerk.
  // Acknowledge connectivity without querying a customer or touching balances.
  if (event.type === "TEST") return { received: true, test: true };
  if (!("app_user_id" in event)) throw new Error("Missing webhook account.");
  // Only re-fetched production purchase records may grant or reverse credit.
  await reconcile(event.app_user_id);
  return { received: true };
}
