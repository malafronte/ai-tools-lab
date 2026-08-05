#!/usr/bin/env node
/* Re-aligns the Excalidraw element order keys (`index`) of an Excalimate V2
 * project before saving, then validates the result with the official codec.
 *
 * WHY: the Excalimate MCP server assigns sequential Excalidraw `index` values
 * (a0, a1, ... aN) to the scene elements. Excalidraw's order-key format
 * (fractional-indexing) REJECTS keys whose fractional part ends with "0":
 * with more than ~62 elements the sequential keys reach 3+ chars and become
 * invalid (e.g. "a90", "a100", "a110"). The app then fails to hydrate the
 * scene (`invalid order key`) and shows an infinite spinner on import.
 *
 * The fix re-generates every element's `index` with the canonical
 * generateNKeysBetween(null, null, n) sequence (the same technique the
 * app itself uses), preserving the array order as the z-order.
 *
 * Usage:
 *   node reindex_project.mjs <file.excalimate.json> [--dry-run]
 *   --dry-run   only report what would change, do not write the file
 *
 * Exit code: 0 ok, 1 invalid/error, 2 wrong usage.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseProjectDocument, ProjectValidationError } from "@excalimate/project-schema";
import { generateNKeysBetween } from "fractional-indexing";

const path = process.argv[2];
const dryRun = process.argv.includes("--dry-run");
if (!path) {
  console.error("uso: node reindex_project.mjs <file.excalimate.json> [--dry-run]");
  process.exit(2);
}

let doc;
try {
  doc = JSON.parse(readFileSync(path, "utf-8"));
} catch (e) {
  console.error(`ERRORE: impossibile leggere/parsare il file (${e.message})`);
  process.exit(1);
}

const elements = doc?.scene?.elements;
if (!Array.isArray(elements) || elements.length === 0) {
  console.error("INVALID: scene.elements assente o vuoto — non è un progetto V2");
  process.exit(1);
}

const n = elements.length;
let keys;
try {
  keys = generateNKeysBetween(null, null, n);
} catch (e) {
  console.error(`ERRORE: impossibile generare le chiavi d'ordine (${e.message})`);
  process.exit(1);
}
if (keys.length !== n) {
  console.error(`key count mismatch: ${keys.length} != ${n}`);
  process.exit(1);
}

const changed = [];
elements.forEach((el, i) => {
  if (el.index !== keys[i]) changed.push({ id: el.id, from: el.index, to: keys[i] });
  el.index = keys[i];
});

// the re-indexed document must still validate as a V2 project
try {
  parseProjectDocument(doc);
} catch (e) {
  console.error(
    "INVALID dopo il re-index:",
    e instanceof ProjectValidationError ? e.message : e.message,
  );
  process.exit(1);
}

console.log(`reindexed ${n} elements; changed ${changed.length}`);
for (const c of changed.slice(0, 10)) {
  console.log(`  ${c.from} -> ${c.to}  (${c.id})`);
}
if (changed.length > 10) console.log(`  ... e altri ${changed.length - 10}`);

if (dryRun) {
  console.log("dry-run: file non modificato");
  process.exit(0);
}

if (changed.length === 0) {
  console.log("niente da modificare (indici già validi)");
  process.exit(0);
}

writeFileSync(path, JSON.stringify(doc, null, 2), "utf-8");
console.log("saved:", path);
