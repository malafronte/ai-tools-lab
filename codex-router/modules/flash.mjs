import { createHash } from "node:crypto";
import { threadIdFromHeaders } from "./codex-session-names.mjs";

export function isFlash(route) {
  return route?.provider === "openrouter" && route.upstreamModel === "~deepseek/deepseek-flash-latest";
}

// LiteLLM conserva user nella conversione Responses -> Chat Completions.
export function setConversation(body, route, headers) {
  if (!isFlash(route)) return;
  const id = threadIdFromHeaders(headers) || body.session_id || body.prompt_cache_key;
  if (typeof id === "string" && id.trim()) {
    body.user = "cr-" + createHash("sha256").update(id).digest("base64url");
  }
}

export function selectEndpoint(body, route) {
  if (!isFlash(route)) return;
  const order = ["deepseek", "deepinfra/fp8"];
  body.provider = { order, only: order, allow_fallbacks: true };
  if (/^cr-[\w-]{43}$/.test(body.user)) {
    body.session_id = body.user;
    delete body.user;
  }
}
