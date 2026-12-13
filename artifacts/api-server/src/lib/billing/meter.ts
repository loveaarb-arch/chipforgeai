import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler } from "express";
import type OpenAI from "openai";
import { BillingError } from "./domain";
import { recordUnmetered, reserveAi, settings, settleAi } from "./store";
import { reconcilePurchases } from "./purchases";

export const billingContext = new AsyncLocalStorage<{ userId: string }>();
export const usageContext: RequestHandler = (req, _res, next) => {
  if (!req.userId) return next(new BillingError(401, "Sign-in required."));
  billingContext.run({ userId: req.userId }, next);
};
export async function meteredCompletion(
  request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
  send: (request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming) => Promise<OpenAI.Chat.Completions.ChatCompletion>,
) {
  const userId = billingContext.getStore()?.userId;
  if (!userId) throw new BillingError(503, "An authenticated usage context is required.");
  const config = await settings();
  if (config.suspended) throw new BillingError(503, "SI usage is paused for an owner accounting review.");
  // This response-size control applies in monitoring too; monitoring bypasses
  // customer deductions, not the owner's configured per-call response ceiling.
  const maxOutputTokens = config.policy.maxOutputTokensPerCall;
  request = { ...request, max_completion_tokens: Math.min(
    request.max_completion_tokens ?? maxOutputTokens,
    maxOutputTokens) };
  if (!config.policy.enabled) {
    const result = await send(request);
    await recordUnmetered(userId, result.usage, result.id);
    if (result.choices.some(c => c.finish_reason === "length")) {
      throw new BillingError(422, `The response reached the configured ${maxOutputTokens.toLocaleString()}-token output limit. Shorten the request; incomplete generated content was not applied.`);
    }
    return result;
  }
  if (request.model !== "gpt-5.4") throw new BillingError(503, "Model pricing must be reviewed before use.");
  // Text-only request: one token cannot represent less than one UTF-8 byte
  // of ordinary text; serialized framing + 1024 bounds role overhead.
  const input = Buffer.byteLength(JSON.stringify(request.messages), "utf8") + 1024;
  const output = request.max_completion_tokens!;
  if (input + output > 272_000) throw new BillingError(400, "Reduce request context to stay within the reviewed standard-price range.");
  await reconcilePurchases(userId);
  const id = await reserveAi(userId, input, output);
  let result: OpenAI.Chat.Completions.ChatCompletion;
  try { result = await send({ ...request, max_completion_tokens: output }); }
  catch {
    await settleAi(userId, id, null);
    throw new BillingError(503, "The SI request could not finish. Its usage reservation is retained until verified; do not repeatedly retry.");
  }
  const status = await settleAi(userId, id, result.usage, result.id);
  if (status !== "settled") throw new BillingError(503, "Provider usage could not be settled. This request needs reconciliation.");
  if (result.choices.some(c => c.finish_reason === "length")) {
    throw new BillingError(422, `The response reached the configured ${maxOutputTokens.toLocaleString()}-token output limit. Actual usage was recorded, but incomplete generated content was not applied. Shorten the request.`);
  }
  return result;
}
