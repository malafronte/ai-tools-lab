import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { customize } from "./customize.mjs";
import { profiles, extraModels } from "./profile.mjs";

const revision = "8549189105c64d22a0503c37bb73316a22edfbcb";
const url = "https://github.com/duolahypercho/codex-router.git";
const [action, ...ids] = process.argv.slice(2);
if (!["prepare", "verify", "install"].includes(action)) throw Error("Uso: node setup.mjs prepare | verify | install [provider ...]");
if (process.platform !== "win32") throw Error("Questa procedura richiede Windows.");
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || major === 22 && minor < 19) throw Error("Serve Node.js >= 22.19.");
const providers = [...new Set(ids.length ? ids : action === "verify" ? Object.keys(profiles) : ["openrouter"])];
if (!providers.every(id => Object.hasOwn(profiles, id))) throw Error("Servizi ammessi: " + Object.keys(profiles).join(", "));
if (ids.length && action === "prepare") throw Error("Scegli i servizi con verify o install.");
const root = path.resolve(process.env.ROUTER_LAB_DIR || path.join(process.env.LOCALAPPDATA, "codex-router-lab"));
const marker = path.join(root, ".git", "router-lab");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
function run(cmd, ...args) {
  execFileSync(cmd, args, { cwd: root, stdio: "inherit", windowsHide: true });
}
const node = (...args) => run(process.execPath, ...args);
const load = name => import(pathToFileURL(path.join(root, "src", name + ".mjs")));
const read = file => fs.readFileSync(file, "utf8").trim();

if (action === "prepare" && !fs.existsSync(root)) {
  fs.mkdirSync(root, { recursive: true });
  git("init", "--quiet");
  git("remote", "add", "origin", url);
  git("fetch", "--depth=1", "origin", revision);
  git("checkout", "--detach", "FETCH_HEAD");
  fs.writeFileSync(marker, revision, { flag: "wx" });
}
if (!fs.existsSync(marker) || read(marker) !== revision || git("rev-parse", "HEAD").trim() !== revision ||
    git("remote", "get-url", "origin").trim() !== url) {
  throw Error("Directory estranea o revisione diversa. Scegli una nuova cartella con ROUTER_LAB_DIR e usa prepare.");
}
if (action === "prepare") {
  console.log("File personalizzati:", customize(root, git));
  run("powershell.exe", "-NoProfile", "-Command", "npm.cmd ci --omit=dev --no-audit --no-fund; exit $LASTEXITCODE");
  console.log("Checkout pronto:", root);
  process.exit(0);
}
if (!fs.existsSync(path.join(root, "src", "flash.mjs"))) throw Error("Completa prima prepare.");
const testing = action === "verify";
if (testing) {
  for (const key of Object.keys(process.env)) {
    if (/^(MODEL_ROUTER_|CODEX_ROUTER_|KIMI_|CODEX_HOME$)|(_TOKEN|_API_KEY|_SECRET)$/i.test(key)) delete process.env[key];
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "router-lab-check-"));
  Object.assign(process.env, { HOME: temp, USERPROFILE: temp, CODEX_HOME: path.join(temp, ".codex") });
  console.log("Stato di prova:", temp);
} else {
  for (const key of Object.keys(process.env)) {
    if (/^(MODEL_ROUTER_|CODEX_ROUTER_|KIMI_CODEX_STATE_DIR)/i.test(key)) throw Error("Rimuovi l'override dalla sessione: " + key);
  }
  if (!process.stdin.isTTY) throw Error("Usa una console interattiva per le credenziali.");
  run("uv", "--version");
}
process.env.MODEL_ROUTER_TARGET = "codex";
const { STATE_DIR, CONFIG_PATH } = await load("paths");
const stateMarker = path.join(STATE_DIR, "lab-profile.json");
const signature = JSON.stringify({ root, revision, providers });
if (!testing) {
  if (fs.existsSync(stateMarker)) {
    if (read(stateMarker) !== signature) throw Error("Profilo esistente differente. Nessuna sostituzione automatica.");
  } else {
    if ((fs.existsSync(STATE_DIR) && fs.readdirSync(STATE_DIR).length) ||
        (fs.existsSync(CONFIG_PATH) && /^(?:model_catalog_json\s*=|\[model_providers\.codex-router\])/m.test(read(CONFIG_PATH)))) {
      throw Error("Router o catalogo esistente. Interrompo prima di modificare lo stato.");
    }
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(stateMarker, signature, { flag: "wx" });
  }
}
const models = extraModels.filter(m => providers.includes(m.provider));
const wanted = providers.flatMap(id => profiles[id].map(m => id + "/" + m));
const modelFile = path.join(STATE_DIR, "user-models.json");
if (fs.existsSync(modelFile)) {
  const existing = JSON.parse(read(modelFile));
  for (const model of models) {
    if (!existing.models.some(m => m.slug === model.slug && m.upstreamModel === model.upstreamModel)) {
      throw Error("Profilo locale modificato. Controlla user-models.json.");
    }
  }
} else {
  const { writePrivateJson } = await load("file-security");
  writePrivateJson(modelFile, { version: 1, models });
}
const { MODEL_BY_SLUG, LISTED_MODELS } = await load("model-registry");
const picker = await load("model-picker-state");
for (const slug of wanted) {
  const route = MODEL_BY_SLUG.get(slug);
  if (!route?.listed || route.searchTool?.mode !== "standalone") throw Error("Controlla modello e strumenti: " + slug);
}
const scope = LISTED_MODELS.filter(m => providers.includes(m.provider)).map(m => m.slug);
if (!fs.existsSync(picker.MODEL_PICKER_STATE_PATH)) {
  picker.setModelSelection(scope, wanted);
}
if (testing) {
  const hidden = picker.readHiddenModels();
  if (picker.effectiveVisibleModels(scope).size !== wanted.length) throw Error("Visibilità incompleta.");
  if (scope.some(s => hidden.has(s) === wanted.includes(s))) throw Error("Selezione incoerente.");
  for (const file of ["api-forwarder", "router", "catalog", "control", "namespace-relay"]) node("--check", "src/" + file + ".mjs");
  node("--test", "test/cache-monitor.test.mjs", "test/flash.test.mjs", "test/zai-cache-usage.test.mjs");
  node("--test", "--test-name-pattern=cooldown failover skips a generic|DeepSeek Pro preserves", "test/model-failover-router.test.mjs");
  console.log("Modelli convalidati:", wanted.join(", "));
} else {
  const { effectiveProviderCredentialStatus } = await load("provider-api-key-routing");
  const { PROVIDERS } = await load("model-registry");
  for (const id of providers) {
    if (!effectiveProviderCredentialStatus(PROVIDERS.get(id), { persistent: true }).configured) {
      console.log("Configura", id);
      node("src/provider-key.mjs", id, "set");
    }
  }
  node("src/setup.mjs", "--providers", providers.join(","), "--no-tray");
  node("src/doctor.mjs");
  node("src/control.mjs", "cache");
  console.log("Riavvia completamente Codex.");
}
