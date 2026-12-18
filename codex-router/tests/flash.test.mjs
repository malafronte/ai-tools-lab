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
