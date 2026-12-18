import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, openSync, fstatSync, readSync, closeSync } from "node:fs";
import path from "node:path";
import { STATE_DIR } from "./paths.mjs";

export const ledger = path.join(STATE_DIR, "cache-requests.jsonl");
export const report = path.join(STATE_DIR, "cache-monitor.html");
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
const label = s => typeof s === "string" && /^[\p{L}\p{N} ._~:@+()/|-]{1,160}$/u.test(s) ? s : null;
let timer;

export function cacheRow(data) {
  const input = count(data.inputTokens);
  const cached = count(data.cachedInputTokens);
  return {
    id: data.id || randomUUID(), at: data.at || new Date().toISOString(),
    model: label(data.model), provider: label(data.provider),
    endpoint: label(data.endpoint) || (data.provider === "openrouter" ? null : label(data.provider)),
    status: count(data.status), inputTokens: input, cachedInputTokens: cached,
    hitPercent: input && cached !== null && cached <= input ? Math.round(10000 * cached / input) / 100 : null,
    costUsd: Number.isFinite(data.costUsd) && data.costUsd >= 0 ? data.costUsd : null,
    savingsUsd: Number.isFinite(data.savingsUsd) ? data.savingsUsd : null,
    source: label(data.source),
  };
}

// A later billing receipt replaces the observation with the same local ID.
// Never persist bearer tokens, generation IDs, thread IDs or message bodies.
export function recordCache(data) {
  try {
    mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
    appendFileSync(ledger, JSON.stringify(cacheRow(data)) + "\n", { mode: 0o600 });
    if (!timer) {
      timer = setTimeout(() => {
        timer = undefined;
        import("./cache-report.mjs").then(m => m.renderReport()).catch(() => {});
      }, 700);
      timer.unref();
    }
  } catch {
    // Diagnostic storage must never affect generation.
  }
}

export function recentCache(limit = 500) {
  let fd;
  try {
    fd = openSync(ledger, "r");
    const size = fstatSync(fd).size;
    const bytes = Buffer.alloc(limit === Infinity ? size : Math.min(size, 2 * 1024 * 1024));
    const n = readSync(fd, bytes, 0, bytes.length, size - bytes.length);
    const rows = new Map();
    for (const line of bytes.toString("utf8", 0, n).split("\n")) {
      try {
        const row = JSON.parse(line);
        if (typeof row?.id === "string" && typeof row.at === "string") rows.set(row.id, cacheRow(row));
      } catch { /* Partial first or last line. */ }
    }
    return [...rows.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
