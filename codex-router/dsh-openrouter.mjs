// Profilo desktop DSH per Windows. Nessun accesso alle credenziali.
import { pathToFileURL } from "node:url";
import { join } from "node:path";
const file = join(process.resourcesPath, "app.asar", "dsh", "node_modules", "@earendil-works", "pi-ai", "dist", "models.generated.js");
const { MODELS } = await import(pathToFileURL(file).href);
const catalog = MODELS.openrouter;
const ids = [
  "~deepseek/deepseek-flash-latest",
  "deepseek/deepseek-v4.1-flash-1214",
  "~deepseek/deepseek-pro-latest",
  "deepseek/deepseek-v4-pro-0813"
];
const find = id => Object.values(catalog).find(m => m.id === id && m.provider === "openrouter");

// Registra 1214 solo se manca nel catalogo integrato.
const template = find(ids[0]);
if (!find(ids[1]) && template?.api === "openai-completions") {
  catalog[ids[1]] = {
    ...template, id: ids[1], name: "DeepSeek: DeepSeek V4.1 Flash 1214",
    contextWindow: 1048576, maxTokens: 393216,
    cost: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 },
  };
}
for (const id of ids) {
  const model = find(id);
  if (model?.api !== "openai-completions") {
    console.warn("DSH: modello OpenRouter assente o protocollo cambiato", id);
    continue;
  }
  const order = ["deepseek", "deepinfra/fp8"];
  model.compat = {
    ...model.compat,
    openRouterRouting: { order, only: [...order], allow_fallbacks: true },
    sendSessionAffinityHeaders: true,
    sessionAffinityFormat: "openrouter",
    supportsUsageInStreaming: true,
  };
}
export default function apply() {}
