import { parseProjectDocument, ProjectValidationError } from "@excalimate/project-schema";
import { readFileSync } from "node:fs";

const path = process.argv[2];
if (!path) {
  console.error("uso: node validate_project.mjs <file.excalimate.json>");
  process.exit(2);
}

const doc = JSON.parse(readFileSync(path, "utf-8"));
try {
  const parsed = parseProjectDocument(doc);
  console.log(
    "VALID - clipEnd:", parsed.playback?.clipEnd,
    "| timeline.duration:", parsed.timeline?.duration,
    "| tracks:", parsed.timeline?.tracks?.length,
    "| actions:", parsed.authoring?.actions?.length,
  );
} catch (e) {
  if (e instanceof ProjectValidationError) {
    console.error("INVALID:", e.message);
  } else {
    console.error("ERRORE:", e.message);
  }
  process.exit(1);
}
