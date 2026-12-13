import type OpenAI from "openai";
import { openai } from "@workspace/integrations-openai-ai-server";
import { meteredCompletion } from "./billing/meter";

/**
 * Data minimization, not an anonymity guarantee. Chip logic and design context
 * still have to be processed by the external model. Do not log inputs/outputs.
 */
export function redactSensitiveText(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[PRIVATE KEY REMOVED]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL REMOVED]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [TOKEN REMOVED]")
    .replace(/\b(?:phone|mobile|telephone)\s*[:=]\s*\+?[\d ().-]{7,}\d/gi, "[PHONE REMOVED]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[IDENTIFIER REMOVED]")
    .replace(/\b(?:sk-(?:proj-)?|sk_live_|sk_test_|ghp_|github_pat_)[A-Za-z0-9_-]{12,}\b/g, "[API KEY REMOVED]")
    .replace(/(\b(?:password|passwd|api[_ -]?key|access[_ -]?token|secret)["']?\s*[:=]\s*)(?:"[^"\n]+"|'[^'\n]+'|[^\s,;}\]]+)/gi, '$1"[CREDENTIAL REMOVED]"');
}

export class AiPrivacyError extends Error {}

export function preparePrivateRequest(
  request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const messages = request.messages.map((message) => {
    if (typeof message.content !== "string") {
      throw new AiPrivacyError("Only text design requests are supported.");
    }
    return { ...message, content: redactSensitiveText(message.content) };
  });
  // Reject oversized requests instead of silently removing required circuit
  // context. No opaque user/session IDs or provider metadata are forwarded.
  if (messages.reduce((total, m) => total + m.content.length, 0) > 200_000) {
    throw new AiPrivacyError("This design request is too large. Please reduce its size.");
  }
  const { user: _user, metadata: _metadata, ...parameters } = request;
  return { ...parameters, messages, store: false };
}

export const privateAi = {
  chat: {
    completions: {
      async create(request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming) {
        const prepared = preparePrivateRequest(request);
        return meteredCompletion(prepared, async parameters => {
        try {
          // SDK retries can create additional billed attempts without usage.
          return await openai.chat.completions.create(parameters, { maxRetries: 0 });
        } catch {
          // Provider errors can echo prompt text, headers, or generated code.
          throw new Error("The SI service is unavailable. Please try again.");
        }
        });
      },
    },
  },
};
