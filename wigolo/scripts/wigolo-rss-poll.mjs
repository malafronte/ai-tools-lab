#!/usr/bin/env node
/**
 * Primer manuale del feed store RSS di wigolo.
 *
 * PERCHE' SERVE
 * In wigolo 0.2.1 la catena RSS e' interrotta: RssFeedEngine.search() legge solo
 * da queryFeedStore(), upsertFeedItems() e' chiamato unicamente da feed-poller.js,
 * e pollFeedsOnce()/pollFeedsForever() non sono invocati da NESSUN punto del
 * codice. Risultato: il motore rss-feed viene registrato nel verticale news
 * (peso 1.5, il piu' alto del pool) ma il suo store resta vuoto per sempre e
 * restituisce 0 risultati, qualunque feed si configuri.
 *
 * Questo script chiama pollFeedsOnce() direttamente, popolando lo store.
 * Va rieseguito periodicamente: i feed cambiano, lo store no.
 *
 * USO
 *   node wigolo-rss-poll.mjs [percorso-dist-di-wigolo]
 *
 * Esempio (Windows Task Scheduler, giornaliero):
 *   node C:\...\wigolo-rss-poll.mjs >> C:\...\rss-poll.log 2>&1
 */
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const DIST =
  process.argv[2] ??
  join(
    process.env.USERPROFILE ?? '',
    'source',
    'repos',
    'ai-tools-lab',
    'wigolo',
    'node-test',
    'node_modules',
    'wigolo',
    'dist'
  );

const pollerPath = join(DIST, 'search', 'core', 'rss', 'feed-poller.js');
const dbPath = join(DIST, 'cache', 'db.js');
const configPath = join(DIST, 'config.js');

let pollFeedsOnce;
let initDatabase;
let closeDatabase;
let getConfig;
try {
  ({ pollFeedsOnce } = await import(pathToFileURL(pollerPath).href));
  ({ initDatabase, closeDatabase } = await import(pathToFileURL(dbPath).href));
  ({ getConfig } = await import(pathToFileURL(configPath).href));
} catch (err) {
  console.error(`Impossibile importare i moduli wigolo da: ${DIST}`);
  console.error(String(err?.message ?? err));
  process.exit(2);
}

// Il feed store scrive su SQLite: senza initDatabase() upsertFeedItems lancia
// "Database not initialized". Stessa sequenza di tool-run.js.
const cfg = getConfig();
const dbFile = join(cfg.dataDir, 'wigolo.db');
try {
  initDatabase(dbFile);
} catch (err) {
  console.error(`initDatabase() fallita su ${dbFile}`);
  console.error(String(err?.message ?? err));
  process.exit(5);
}

const started = Date.now();
let results;
try {
  results = await pollFeedsOnce();
} catch (err) {
  console.error(`pollFeedsOnce() ha lanciato: ${String(err?.message ?? err)}`);
  process.exit(3);
} finally {
  try { closeDatabase(); } catch { /* best effort */ }
}

console.log(`=== wigolo RSS poll — ${new Date().toISOString()} ===`);
console.log(`dist: ${DIST}`);

if (results.length === 0) {
  console.log('Nessun feed configurato.');
  console.log('Crea ~/.wigolo/rss-feeds.json con un array di { "url": "..." }');
  process.exit(1);
}

let ok = 0;
let added = 0;
for (const r of results) {
  if (r.ok) ok += 1;
  added += r.itemsAdded;
  const mark = r.ok ? 'OK  ' : 'FAIL';
  const err = r.error ? `  (${r.error})` : '';
  console.log(`  ${mark} +${String(r.itemsAdded).padStart(3)} item  ${r.feedUrl}${err}`);
}

console.log(`--- ${ok}/${results.length} feed ok, ${added} item nuovi, ${Date.now() - started} ms`);
process.exit(ok === 0 ? 4 : 0);
