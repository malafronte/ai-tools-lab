import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const dir = mkdtempSync(path.join(os.tmpdir(), "router-cache-test-"));
process.env.MODEL_ROUTER_STATE_DIR = dir;
const { cacheRow, recordCache, recentCache, report, ledger } = await import("../src/cache-ledger.mjs");
const { renderReport } = await import("../src/cache-report.mjs");
const { observeCache, receipt } = await import("../src/cache-observer.mjs");
test.after(() => rmSync(dir, { recursive: true, force: true }));

async function relay(raw, type = "text/event-stream", provider = { id: "openrouter" }) {
  const response = Object.assign(new EventEmitter(), { writableFinished: true, statusCode: 200 });
  const rows = [];
  const tap = observeCache({ provider, model: { slug: "model" } }, response, row => rows.push(row))(type);
  const bytes = Buffer.from(raw);
  tap.write(bytes.subarray(0, 7));
  tap.end(bytes.subarray(7));
  const parts = [];
  for await (const part of tap) parts.push(part);
  assert.deepEqual(Buffer.concat(parts), bytes);
  response.emit("finish");
  response.emit("close");
  assert.equal(rows.length, 1);
  return rows[0];
}

test("stream preserves bytes, usage and actual endpoint without logging content", async () => {
  const row = await relay('data: {"provider":"DeepInfra","id":"gen-test","choices":[{"text":"private_data"}]}\r\n\r\ndata: {"usage":{"prompt_tokens":80,"prompt_tokens_details":{"cached_tokens":60},"cost":0.001}}\n\ndata: [DONE]');
  assert.equal(row.endpoint, "DeepInfra");
  assert.equal(row.hitPercent, 75);
  assert.equal(row.costUsd, 0.001);
  assert.equal(row.savingsUsd, null);
  assert.doesNotMatch(JSON.stringify(row), /gen-test|private_data/);
});

test("JSON and SSE distinguish zero and absent measurements", async () => {
  const row = await relay('{"usage":{"prompt_tokens":15,"prompt_cache_hit_tokens":0}}', "application/json", { id: "deepseek" });
  assert.equal(row.hitPercent, 0);
  assert.equal(row.costUsd, null);
  assert.equal(row.endpoint, "deepseek");
  const missing = await relay("data: bad\n\ndata: [DONE]\n");
  assert.equal(missing.hitPercent, null);
  assert.equal(missing.endpoint, null);
  const a = await relay('data: {"message":{"usage":{"input_tokens":10,"cache_read_input_tokens":80,"cache_creation_input_tokens":10}}}\n', "text/event-stream", { id: "test", protocol: "anthropic" });
  assert.equal(a.hitPercent, 80);
});

test("receipt enriches one request, including negative net discounts, with no credential storage", async () => {
  const row = cacheRow({ provider: "openrouter", model: "test" });
  const session = { baseUrl: "https://openrouter.ai/api/v1", apiKey: "private_token" };
  const lookup = async (url, opts) => {
    assert.equal(url, session.baseUrl + "/generation?id=gen-abc");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.headers.authorization, "Bearer private_token");
    return Response.json({ data: { id: "gen-abc", provider_name: "DeepSeek", total_cost: 0,
      cache_discount: -0.003, native_tokens_prompt: 100, native_tokens_cached: 65 } });
  };
  const result = await receipt(session, "gen-abc", row, lookup);
  assert.equal(result.endpoint, "DeepSeek");
  assert.equal(result.costUsd, 0);
  assert.equal(result.savingsUsd, -0.003);
  assert.equal(result.hitPercent, 65);
  recordCache(row);
  recordCache(result);
  assert.deepEqual(recentCache(), [result]);
  assert.doesNotMatch(readFileSync(ledger, "utf8"), /private_token|gen-abc/);
  await renderReport();
  const html = readFileSync(report, "utf8");
  assert.match(html, /DeepSeek/);
  new vm.Script(html.split("<script>")[1].split("</script>")[0]);
});

test("custom endpoints, invalid generation IDs and unrelated receipts are ignored", async () => {
  const session = { baseUrl: "https://openrouter.ai/api/v1", apiKey: "fake" };
  const unexpected = () => assert.fail("unexpected network");
  assert.equal(await receipt({ ...session, baseUrl: "http://localhost" }, "gen-a", {}, unexpected), undefined);
  assert.equal(await receipt(session, "gen-a&foo", {}, unexpected), undefined);
  assert.equal(await receipt(session, "gen-a", {}, async () => Response.json({ data: { id: "gen-b" } })), undefined);
});
