import test from "node:test";
import assert from "node:assert/strict";
import { isFlash, setConversation, selectEndpoint } from "../src/flash.mjs";

test("Flash separa conversazioni e provider", () => {
  const route = { provider: "openrouter", upstreamModel: "~deepseek/deepseek-flash-latest" };
  const turn = key => {
    const body = { prompt_cache_key: key };
    setConversation(body, route, {});
    const wire = { user: body.user };
    selectEndpoint(wire, route);
    return wire;
  };
  const first = turn("thread-a");
  assert.deepEqual(first, turn("thread-a"));
  assert.notEqual(first.session_id, turn("thread-b").session_id);
  assert.notEqual(first.session_id, "thread-a");
  const order = ["deepseek", "deepinfra/fp8"];
  assert.deepEqual(first.provider, { order, only: order, allow_fallbacks: true });
  assert.equal(first.user, undefined);
  assert.equal(isFlash({ ...route, provider: "deepseek" }), false);
  assert.equal(isFlash({ ...route, upstreamModel: "other" }), false);
});

test("Only the four specified OpenRouter IDs get endpoint constraints and session handling", () => {
  for (const upstreamModel of [
  "~deepseek/deepseek-flash-latest",
  "deepseek/deepseek-v4.1-flash-1214",
  "~deepseek/deepseek-pro-latest",
  "deepseek/deepseek-v4-pro-0813"
]) {
    const model = { provider: "openrouter", upstreamModel };
    const body = { prompt_cache_key: "conversation" };
    setConversation(body, model, {});
    selectEndpoint(body, model);
    const order = ["deepseek", "deepinfra/fp8"];
    assert.deepEqual(body.provider, { order, only: order, allow_fallbacks: true });
    assert.match(body.session_id, /^cr-[\w-]{43}$/);
    assert.equal(body.user, undefined);
  }
  for (const upstreamModel of ["deepseek/deepseek-v4-pro", "~deepseek/deepseek-flash-latest:tee", "openai/gpt-5.4"]) {
    const model = { provider: "openrouter", upstreamModel };
    const body = { provider: { sort: "price" }, prompt_cache_key: "thread" };
    const original = structuredClone(body);
    setConversation(body, model, {});
    selectEndpoint(body, model);
    assert.deepEqual(body, original);
  }
});
