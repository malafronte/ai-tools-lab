import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export function customize(root, git) {
  const files = new Map();
  function edit(name, rules) {
    let source = git("show", "HEAD:src/" + name + ".mjs");
    for (const [a, b] of rules) {
      if (source.split(a).length !== 2) throw Error("Punto di modifica inatteso in " + name + " / " + a);
      source = source.replace(a, () => b);
    }
    files.set("src/" + name + ".mjs", source);
  }
  for (const name of ["flash", "cache-ledger", "cache-observer", "cache-report"]) {
    files.set("src/" + name + ".mjs", fs.readFileSync(path.join(here, "modules", name + ".mjs"), "utf8"));
  }
  for (const name of ["cache-monitor", "flash"]) {
    const file = name + ".test.mjs";
    files.set("test/" + file, fs.readFileSync(path.join(here, "tests", file), "utf8"));
  }
  for (const name of ["deepseek-v4-pro", "deepseek-v4.1-flash"]) {
    const file = "config/deepseek/" + name + ".json";
    const original = git("show", "HEAD:" + file);
    const model = JSON.parse(original).models[0];
    if (model.slug !== "deepseek/" + name || model.searchTool) throw Error(file);
    files.set(file, original.replace('"listed": true,', '"listed": true,\n      "searchTool": { "mode": "standalone" },'));
  }

  const original = git("show", "HEAD:src/catalog.mjs");
  const start = original.indexOf("  const name = identityName(model);", original.indexOf("function rewriteIdentity("));
  const end = original.indexOf("\n}", start);
  if (start < 0 || end <= start) throw Error("Identità del modello");
  edit("catalog", [[original.slice(start, end), String.raw`  const intro = /^(\s*)You are Codex(?:, (?:a coding agent|an agent) based on GPT-\d+(?:\.\d+)*(?:[- ][a-z0-9]+)*)?(?:\.(?=\s|$)|$)/i;
  return text.replace(intro, (_, space) => space + "You are a coding agent based on " +
    identityName(model) + ". Codex is the application. Identify yourself by the configured model name. Do not infer the version behind an alias.");`]]);

  edit("namespace-relay", [
    ["      const shadowedByClient =\n        (visibleNames.has(name) || liveWireNames.has(wireName)) && !priorOwner;",
     `      const pending = DEFERRED_DEFINITIONS.get(namespaces)?.get(name);
      const match = pending && nativeToolKey(pending.namespace, pending.name) === candidate.identity;
      const shadowedByClient =
        (visibleNames.has(name) || (!match && liveWireNames.has(wireName))) && !priorOwner;`],
    ["        ...candidate,\n        name,\n        outputIndex: index,", "        ...candidate,\n        ...(match ? { tool: pending.tool } : {}),\n        name,\n        outputIndex: index,"],
  ]);
  edit("router", [
    ["function recordObservedUsage(fields, diagnostics) {", `import { recordCache } from "./cache-ledger.mjs";
import { setConversation, isFlash } from "./flash.mjs";

function recordObservedUsage(fields, diagnostics) {
  const model = MODEL_BY_SLUG.get(fields.model);
  if (!model || providerForModel(model)?.kind !== "openai-compatible") {
    const { model: slug, status, provider, inputTokens, cachedInputTokens } = fields;
    recordCache({ model: slug, provider, status, inputTokens, cachedInputTokens, source: "Router" });
  }`],
    ["function needsConsoleGoResponsesToolCompatibility(route) {", `function copilotDiscovery(route, tools, input) {
  return providerForModel(route)?.authProfile === "github-copilot" &&
    route.searchTool?.mode === "standalone" && (
      (Array.isArray(tools) && tools.some(t => t?.type === "tool_search" && t.execution === "client")) ||
      (Array.isArray(input) && input.some(t => ["tool_search_call", "tool_search_output"].includes(t?.type)))
    );
}

function needsConsoleGoResponsesToolCompatibility(route) {`],
    ["const providerInput = (needsConsoleGoResponsesToolCompatibility(route) || usesDeepSeekResponses(route))",
     "const providerInput = (needsConsoleGoResponsesToolCompatibility(route) || usesDeepSeekResponses(route) || copilotDiscovery(route, payload.tools, compatibleInput))"],
    ["const clientTools = chatCompletionsProvider || deepSeekResponses || consoleGoResponsesCompatibility",
     "const bridge = consoleGoResponsesCompatibility || copilotDiscovery(route, payload.tools, agedInput);\n  const clientTools = chatCompletionsProvider || deepSeekResponses || bridge"],
    ["} else if (consoleGoResponsesCompatibility) {", "} else if (bridge) {"],
    ["if (chatCompletionsProvider || consoleGoResponsesCompatibility || deepSeekResponses)", "if (chatCompletionsProvider || bridge || deepSeekResponses)"],
    ["if (consoleGoResponsesCompatibility || deepSeekResponses)", "if (bridge || deepSeekResponses)"],
    ["    const exactRouteProbe = exactRouteProbeRequested(request.headers);", ""],
    ["const directRoute = MODEL_BY_SLUG.get(requestedModel);", "const directRoute = MODEL_BY_SLUG.get(requestedModel);\n    const exactRouteProbe = exactRouteProbeRequested(request.headers) || isFlash(directRoute);"],
    ...["body","routed"].map(v => ["applyRoutedServiceTier(" + v + ", payload, route);",
      "setConversation(" + v + ", route, request.headers);\n  applyRoutedServiceTier(" + v + ", payload, route);"]),
  ]);
  edit("api-forwarder", [
    ["async function relayUpstreamResponse(", 'import { observeCache } from "./cache-observer.mjs";\nimport { selectEndpoint } from "./flash.mjs";\n\nasync function relayUpstreamResponse('],
    ["  if (adapter) payload = adapter.normalizeBody(payload, model);","  if (adapter) payload = adapter.normalizeBody(payload, model);\n  selectEndpoint(payload, model);"],
    ['  const normalized = normalizeBody(original, request.headers["content-type"], route);','  const normalized = normalizeBody(original, request.headers["content-type"], route);\n  normalized.observe = observeCache(normalized, response);'],
    ["  telemetryUpstream = upstream,", "  telemetryUpstream = upstream,\n  session,"],
    ["  const transform = [", "  const transform = [\n    normalized.observe(upstreamContentType, session),"],
    ["  const denylist = transform.length", "  const denylist = responsesStream || responsesJson || replayJson || grokStream"],
    ["    deferredUpstreamLimits || upstream,", "    deferredUpstreamLimits || upstream,\n    session,"],
  ]);
  edit("control", [['} else if (args[0] === "provider-usage") {', `} else if (args[0] === "cache") {
  const { recentCache, report } = await import("./cache-ledger.mjs");
  await (await import("./cache-report.mjs")).renderReport();
  if (args.includes("--json")) console.log(JSON.stringify(recentCache(args.includes("--all") ? Infinity : 500)));
  else { console.table(recentCache(25)); console.log(report); }
} else if (args[0] === "provider-usage") {`]]);

  // Il test originale presuppone che la sorgente non dichiari la ricerca.
  // Mantieni quel caso e prova separatamente il contratto di DeepSeek Pro.
  const failover = "test/model-failover-router.test.mjs";
  const suite = git("show", "HEAD:" + failover);
  const a = suite.indexOf('test("cooldown failover skips a generic');
  const b = suite.indexOf('test("a fallback rebuild', a);
  if (a < 0 || b <= a) throw Error(failover);
  const originalTest = suite.slice(a, b);
  const generic = originalTest.replace("      deepseek: {", '      "grok-api": {')
    .replace("...TURN_BODY,", "...TURN_BODY, model: V2_PRIMARY.slug,");
  const pro = originalTest.slice(0, originalTest.indexOf("    const logs = child.testErrors();"))
    .replace("cooldown failover skips a generic candidate rejected by search compatibility", "DeepSeek Pro preserves standalone search in failover")
    .replace("chain: [GENERIC_SEARCH_INCOMPATIBLE.slug, FALLBACK.slug],", "chain: [FALLBACK.slug, V2_THIRD.slug], v2Credentials: true,")
    .replace("FALLBACK.gatewayModel", "V2_THIRD.gatewayModel")
    .replace("rejected generic candidate", "incompatible API candidate")
    + originalTest.slice(originalTest.indexOf("  } finally {"));
  files.set(failover, suite.slice(0, a) + generic + pro + suite.slice(b));

  // Verifica l'intero insieme prima di scrivere. Accetta solo la base o il risultato atteso.
  const norm = s => s.replaceAll("\r\n", "\n");
  for (const [file, contents] of files) {
    const target = path.join(root, file);
    if (!fs.existsSync(target)) continue;
    if (fs.lstatSync(target).isSymbolicLink()) throw Error(file);
    const current = norm(fs.readFileSync(target, "utf8"));
    if (current === norm(contents)) continue;
    if (!git("ls-files", "--", file).trim() || current !== norm(git("show", "HEAD:" + file))) {
      throw Error("Modifiche locali da conservare in " + file);
    }
  }
  for (const [file, contents] of files) {
    const target = path.join(root, file);
    if (!fs.existsSync(target) || norm(fs.readFileSync(target, "utf8")) !== norm(contents)) fs.writeFileSync(target, contents);
  }
  return files.size;
}
