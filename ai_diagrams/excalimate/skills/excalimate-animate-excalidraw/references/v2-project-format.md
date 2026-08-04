# V2 project file format

Reference for composing and validating the `.excalimate.json` document (Step 7 of the skill and the export workflow).

## 1. Structure

The exported file must match `@excalimate/project-schema` exactly. It is composed from the outputs of `get_scene` + `get_timeline`:

```json
{
  "version": "2.0.0",
  "metadata": {
    "id": "project-id",
    "name": "Project Name",
    "createdAt": "2026-01-01T00:00:00.000Z",
    "updatedAt": "2026-01-01T00:00:00.000Z"
  },
  "scene": {
    "elements": [ ...from get_scene... ],
    "appState": {},
    "files": {}
  },
  "timeline": {
    ...timeline.timeline from get_timeline...
  },
  "playback": {
    "clipStart": ...clipStart from get_timeline...,
    "clipEnd": ...clipEnd from get_timeline...,
    "cameraFrame": ...cameraFrame from get_timeline...
  },
  "authoring": {
    ...authoring from get_timeline...
  },
  "preferredWorkspace": "studio"
}
```

## 2. Critical rules

- `version` must be the STRING `"2.0.0"` (not the number 2)
- `scene` is an OBJECT `{elements, appState, files}`, NOT a flat array
- `playback` uses `clipStart`/`clipEnd`, NOT `clipRange`
- `metadata` requires `id`, `name`, `createdAt`, `updatedAt` — all mandatory
- `createdAt`/`updatedAt` must be ISO 8601 datetimes
- `scene.elements` uses `.passthrough()` (extra Excalidraw properties OK)
- All other schema sections use `.strict()` (no extra properties)
- Actions (`authoring.actions`) require: `parameters`, `ownership` (trackId, keyframeIds, startMs/endMs), `generatedHash`, `status: "managed"` — validation fails if any are missing

## 3. Checkpoint extraction

`save_checkpoint` stores state only in the server's memory — it produces no file. `load_checkpoint` returns a message, not the data. To extract the project:

1. `get_scene` → elements array → `.scene.elements`
2. `get_timeline` → `timeline` (AnimationTimelineSchema) → `.timeline`; `clipStart`/`clipEnd`/`cameraFrame` → `.playback`; `authoring` → `.authoring`
3. Compose the V2 document with a script (Node.js or manual), adding `version`, `metadata`, `preferredWorkspace`

## 4. Video export: browser-only

The MCP server **cannot export video/GIF** — rendering uses WebCodecs (a browser API). The only CLI output is the V2 JSON project. For video: import into app.excalimate.com (or the local app) → Export. The `excalimate-narrated-video` skill automates this step.

## 5. Validation

```powershell
# official codec (after npm install in tools/)
node tools\validate_project.mjs <file>.excalimate.json
# in session: validate_project → must return "valid V2"
```

Typical errors:
- `Unsupported project version "missing"` → `version` is not the string `"2.0.0"`
- `... time: Number must be greater than or equal to 0` → keyframe with a negative time
- `authoring.actions.N.parameters: Required` → action without `parameters`/`ownership`/`status`
