import { Transform } from "node:stream";
import { setTimeout as wait } from "node:timers/promises";
import { cacheRow, recordCache } from "./cache-ledger.mjs";
import { readResponseBody } from "./http-utils.mjs";

const base = "https://openrouter.ai/api/v1";
const valid = n => Number.isSafeInteger(n) && n >= 0;
const cap = 4 * 1024 * 1024;
let pending = 0;

// OpenRouter reports the final endpoint and net cache discount per generation.
// A custom base URL must never cause its credentials to be sent elsewhere.
export async function receipt(session, id, row, send = fetch) {
  if (session?.baseUrl?.replace(/\/$/, "") !== base || !session.apiKey ||
      !/^gen-[a-zA-Z0-9_-]{1,160}$/.test(id) || pending >= 16) return;
  pending++;
  try {
    for (const delay of [0, 1000, 3500]) {
      if (delay) await wait(delay);
      const signal = AbortSignal.timeout(4500);
      const r = await send(base + "/generation?id=" + id, {
        headers: { authorization: "Bearer " + session.apiKey }, redirect: "error", signal,
      });
      if (!r.ok) {
        await r.body?.cancel();
        if (r.status === 404) continue;
        return;
      }
      const d = JSON.parse(await readResponseBody(r, { maxBytes: 262144, signal })).data;
      if (!d || d.id !== id) return;
      return cacheRow({
        ...row, source: "OpenRouter generation", endpoint: d.provider_name || row.endpoint,
        costUsd: d.total_cost ?? row.costUsd, savingsUsd: d.cache_discount ?? row.savingsUsd,
        inputTokens: d.native_tokens_prompt ?? row.inputTokens,
        cachedInputTokens: d.native_tokens_cached ?? row.cachedInputTokens,
      });
    }
  } finally {
    pending--;
  }
}

export function observeCache(normalized, response, save = recordCache) {
  const route = normalized.provider.id;
  const or = route === "openrouter" && !normalized.provider.generic;
  const data = { model: normalized.model.slug, provider: route, source: "API" };
  let id, session, done = false;
  function finish() {
    if (done) return;
    done = true;
    const row = cacheRow({ ...data, status: response.writableFinished ? response.statusCode : 0 });
    save(row);
    if (or && id && session) {
      receipt(session, id, row).then(detail => { if (detail) save(detail); }).catch(() => {});
    }
  }
  response.once("finish", finish);
  response.once("close", finish);

  function inspect(text) {
    try {
      const event = JSON.parse(text);
      const p = event?.response ?? event?.message ?? event;
      const u = p?.usage ?? event?.usage;
      if (or) {
        if (typeof p?.id === "string" && p.id.startsWith("gen-")) id = p.id;
        if (typeof p?.provider === "string") data.endpoint = p.provider;
        if (Number.isFinite(u?.cost)) data.costUsd = u.cost;
        if (Number.isFinite(u?.cache_discount)) data.savingsUsd = u.cache_discount;
      }
      if (!u) return;
      const input = u.prompt_tokens ?? u.input_tokens;
      const cached = u.prompt_tokens_details?.cached_tokens ?? u.input_tokens_details?.cached_tokens ??
        u.prompt_cache_hit_tokens ?? u.cache_read_input_tokens;
      if (valid(cached)) data.cachedInputTokens = cached;
      if (valid(input)) {
        // Anthropic counts read/write tokens separately from uncached input.
        data.inputTokens = normalized.provider.protocol === "anthropic"
          ? input + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
          : input;
      }
    } catch { /* Ignore incomplete and non-JSON frames. */ }
  }

  return (type, upstreamSession) => {
    session = upstreamSession;
    const stream = /text\/event-stream/i.test(type);
    if (!stream && !/json/i.test(type)) return;
    let parts = [], length = 0;
    function consume(chunk, end) {
      length += chunk.length;
      if (length <= cap && chunk.length) parts.push(chunk);
      if (!end) return;
      if (length && length <= cap) {
        const text = Buffer.concat(parts, length).toString("utf8").trim();
        if (!stream) inspect(text);
        else if (text.startsWith("data:")) inspect(text.slice(5));
      }
      parts = [];
      length = 0;
    }
    return new Transform({
      transform(chunk, _, cb) {
        let start = 0;
        if (stream) {
          for (let i; (i = chunk.indexOf(10, start)) >= 0; start = i + 1) {
            consume(chunk.subarray(start, i), true);
          }
        }
        consume(chunk.subarray(start), false);
        cb(null, chunk);
      },
      flush(cb) { consume(Buffer.alloc(0), true); cb(); },
    });
  };
}
