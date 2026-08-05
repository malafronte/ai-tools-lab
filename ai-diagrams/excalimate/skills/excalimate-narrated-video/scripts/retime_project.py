#!/usr/bin/env python3
"""Generic retime of an Excalimate V2 project, aligning fades and camera to the speech timestamps.

Principle: each section of the narrated script (sections.json) has absolute timestamps
in the concatenated audio file. The project's actions are grouped per section
(action_ids in script.json, otherwise conventional prefixes) and their timings are
rescaled proportionally to the spoken duration. The camera is segmented into
"shots" (constant position) and the segments are mapped in order to the sections,
with overlap rules for the shots absorbed by the opening.

Usage:
    python retime_project.py --project in.excalimate.json --sections sections.json --out out.excalimate.json
"""

import argparse
import hashlib
import json
import re
import uuid
from pathlib import Path

CAMERA_LEAD_MS = 250       # camera arrives 200-300ms before the content
CAMERA_TAIL_MS = 300       # hold ends 300ms before the speech ends
FINAL_HOLD_MS = 1000       # hold after the last word
CLIP_TAIL_MS = 3000        # clip = total speech + 3s (1s hold + 2s pullback)
DEFAULT_LEAD_IN_MS = 300   # initial silence in the audio file (sections.json overrides it)
OPENING_TRANSITION_MS = 400  # gap between the opening hold and the first shot:
                             # prevents same-time keyframes (opening end + shot
                             # arrival) which make the renderer drift during intro

CAMERA_TARGET = "__camera_frame__"
CAMERA_PROPS = ("translateX", "translateY", "scaleX", "scaleY")


def new_kf_id():
    return "kf_" + uuid.uuid4().hex[:10]


def kf(time, value, easing="easeOut"):
    return {"id": new_kf_id(), "time": int(round(time)), "value": value, "easing": easing}


def camera_segments(tracks):
    """Segment the camera tracks into shots (constant position) and return
    (segments, track_order) where each segment is:
        {"start": t0, "end": t1, "values": {prop: value}, "kfs": {prop: [kf,...]}}
    """
    cam = {}
    for t in tracks:
        if t["targetId"] == CAMERA_TARGET and t["property"] in CAMERA_PROPS:
            cam[t["property"]] = t["keyframes"]
    if not cam:
        return None

    # unique sorted times, with the value of each property at that time
    times = sorted({k["time"] for kfs in cam.values() for k in kfs})
    val_at = {}
    for prop, kfs in cam.items():
        val_at[prop] = {k["time"]: k for k in kfs}

    segments = []
    cur_start = None
    cur_values = None
    cur_kfs = {p: [] for p in cam}
    prev_time = None

    def position(t):
        return tuple((val_at[p].get(t) or {}).get("value") for p in CAMERA_PROPS if p in cam)

    for i, t in enumerate(times):
        pos = position(t)
        if cur_values is None or pos != cur_values:
            if cur_start is not None:
                # the segment window goes from the arrival to the LAST keyframe
                # (not the next boundary), so holds stay intact
                segments.append({"start": cur_start, "end": prev_time,
                                 "values": cur_values, "kfs": cur_kfs})
            cur_start, cur_values = t, pos
            cur_kfs = {p: [] for p in cam}
        for p in cam:
            k = val_at[p].get(t)
            if k is not None:
                cur_kfs[p].append(k)
        prev_time = t
    if cur_start is not None:
        segments.append({"start": cur_start, "end": prev_time,
                         "values": cur_values, "kfs": cur_kfs})
    return segments


def map_time(old, a, b, A, B):
    """Linear proportion of old in [a,b] -> [A,B]. If a==b, use B."""
    if b <= a:
        return B
    return A + (old - a) * (B - A) / (b - a)


def build_action_sections(proj, script):
    """Group the actions per script section. Returns a list of
    (section, [actions]) in script order; fails if any action is left out.
    """
    sections = script["sections"]
    actions = proj["authoring"]["actions"]

    assigned = {}
    missing_actions = set()
    for sec in sections:
        ids = sec.get("action_ids")
        if not ids:
            prefixes = sec.get("action_id_prefixes")
            if prefixes:
                ids = [a["id"] for a in actions
                       if any(a["id"].startswith(p) for p in prefixes)]
            else:
                ids = []
        for aid in ids:
            if aid not in {a["id"] for a in actions}:
                print(f"WARNING: action '{aid}' declared but not present in the project")
                continue
            if aid in assigned:
                raise ValueError(f"action '{aid}' assigned to more than one section")
            assigned[aid] = sec["id"]

    unassigned = [a["id"] for a in actions if a["id"] not in assigned]
    if unassigned:
        raise ValueError(
            "actions not assigned to any section: " + ", ".join(unassigned)
            + " (add 'action_ids' to the sections of script.json)")

    out = []
    for sec in sections:
        sec_actions = [a for a in actions if assigned[a["id"]] == sec["id"]]
        if not sec_actions:
            print(f"WARNING: section '{sec['id']}' without actions")
        out.append((sec, sec_actions))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--sections", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    proj = json.loads(Path(args.project).read_text(encoding="utf-8"))
    speech = json.loads(Path(args.sections).read_text(encoding="utf-8"))
    sections = speech["sections"]
    lead_in = speech.get("lead_in_ms", DEFAULT_LEAD_IN_MS)
    total_ms = speech["total_ms"]

    action_sections = build_action_sections(proj, speech)

    # ---- 1) actions: timings proportional to the spoken duration ----
    track_of = {t["targetId"]: t["id"] for t in proj["timeline"]["tracks"]
                if t["property"] == "opacity"}
    new_actions = []
    new_opacity_tracks = {}

    for idx, (sec, sec_actions) in enumerate(action_sections):
        S = {k: v for k, v in sec.items() if k in ("start_ms", "end_ms")}
        s_start, s_end = sec["start_ms"], sec["end_ms"]
        if not sec_actions:
            continue
        span_start = min(a["timing"]["startMs"] for a in sec_actions)
        span_end = max(a["timing"]["startMs"] + a["timing"]["durationMs"]
                       + a["timing"].get("staggerMs", 0) * max(len(a["targetIds"]) - 1, 0)
                       for a in sec_actions)
        scale = (s_end - s_start) / (span_end - span_start) if span_end > span_start else 1.0
        # first section: the speech starts after the lead-in
        base = s_start + (lead_in + 100 if idx == 0 else 0)

        for action in sec_actions:
            old_start = action["timing"]["startMs"]
            duration = action["timing"]["durationMs"]
            stagger = action["timing"].get("staggerMs", 0)
            new_start = base + (old_start - span_start) * scale

            ownership = []
            for i, tid in enumerate(action["targetIds"]):
                t0 = new_start + i * stagger
                t1 = t0 + duration
                kf0, kf1 = kf(t0, 0), kf(t1, 1)
                new_opacity_tracks[tid] = [kf0, kf1]
                ownership.append({
                    "trackId": track_of.get(tid, f"track_{tid}"),
                    "targetId": tid,
                    "property": "opacity",
                    "keyframeIds": [kf0["id"], kf1["id"]],
                    "startMs": int(round(t0)),
                    "endMs": int(round(t1)),
                })

            timing = {
                "startMs": int(round(new_start)),
                "durationMs": duration,
                "staggerMs": stagger,
                "startMode": "absolute",
            }
            new_actions.append({
                "id": action["id"],
                "type": "fade",
                "targetIds": list(action["targetIds"]),
                "timing": timing,
                "easing": "easeOut",
                "parameters": {},
                "ownership": ownership,
                "generatedHash": hashlib.md5(
                    json.dumps(timing, sort_keys=True).encode()).hexdigest()[:8],
                "status": "managed",
            })

    # ---- 2) camera: segments mapped in order to the sections ----
    segs = camera_segments(proj["timeline"]["tracks"])
    last_end = max(sec["end_ms"] for sec in sections)
    clip_end = total_ms + CLIP_TAIL_MS

    new_cam_tracks = {}
    if segs:
        # assignment: middle[j] -> sections[j], discarding the shots that
        # overlap the opening or the previous window (e.g. the title zoom
        # absorbed by the full view during the narration)
        middle = segs[1:-1] if len(segs) > 2 else []
        kept = []  # (segment, (j, A, B))
        prev_end = None
        for j, seg in enumerate(middle):
            if j >= len(sections):
                print(f"WARNING: {len(middle) - len(sections)} camera shots "
                      "beyond the sections, absorbed")
                break
            A = sections[j]["start_ms"] - CAMERA_LEAD_MS
            B = sections[j]["end_ms"] - CAMERA_TAIL_MS
            if A < 0:
                continue  # negative arrival: shot absorbed by the opening
            if prev_end is not None and A < prev_end:
                continue  # overlap: absorbed (e.g. the title zoom)
            kept.append((seg, (j, A, B)))
            prev_end = B

        # the opening (full view) covers the initial narration until
        # the first section with a dedicated shot arrives
        opening_end = kept[0][1][1] - CAMERA_TAIL_MS if kept else 0
        if kept:
            j0 = kept[0][1][0]
            opening_end = sections[j0]["start_ms"] - CAMERA_LEAD_MS

        # extension: consecutive sections without a dedicated shot (same framing)
        kept_indices = [j for seg, (j, A, B) in kept]
        for i, j in enumerate(kept_indices):
            j2 = kept_indices[i + 1] if i + 1 < len(kept_indices) else len(sections)
            if j2 > j + 1:
                last_uncovered = sections[j2 - 1]
                jj, A, B = kept[i][1]
                kept[i] = (kept[i][0], (jj, A, max(B, last_uncovered["end_ms"] - CAMERA_TAIL_MS)))

        # closing: [end of the last speech + hold, clip_end]
        closing_A = last_end + FINAL_HOLD_MS
        closing_old_start = kept[-1][0]["end"] if kept else segs[-1]["start"]

        for t in proj["timeline"]["tracks"]:
            if t["targetId"] == CAMERA_TARGET:
                new_cam_tracks[t["property"]] = {
                    "id": t["id"], "targetId": CAMERA_TARGET,
                    "targetType": "element", "property": t["property"],
                    "enabled": True, "keyframes": [],
                }

        def add_kfs(seg, a, b, A, B):
            for p, kfs in seg["kfs"].items():
                for k in kfs:
                    nt = map_time(k["time"], a, b, A, B)
                    new_cam_tracks[p]["keyframes"].append(kf(nt, k["value"], k["easing"]))

        # map the opening to [0, opening_end - OPENING_TRANSITION_MS], leaving a
        # short gap so the first shot's arrival keyframe (at opening_end) never
        # shares a time with the opening's last hold keyframe. Same-time
        # keyframes with different values cause the renderer to interpolate the
        # whole intro toward the first shot (visible drift / white borders).
        opening_map_end = max(0, opening_end - OPENING_TRANSITION_MS)
        add_kfs(segs[0], segs[0]["start"], segs[0]["end"], 0, opening_map_end)
        for seg, (j, A, B) in kept:
            add_kfs(seg, seg["start"], seg["end"], A, B)
        # extended hold at the last section's position (1s after the last
        # word), then slow pullback towards the full view
        if kept and closing_A > kept[-1][1][2]:
            last_seg = kept[-1][0]
            props = [p for p in CAMERA_PROPS if p in last_seg["kfs"]]
            for p, val in zip(props, last_seg["values"]):
                if p in new_cam_tracks:
                    new_cam_tracks[p]["keyframes"].append(kf(closing_A, val))
        add_kfs(segs[-1], closing_old_start, segs[-1]["end"], closing_A, clip_end)

        for p in CAMERA_PROPS:
            if p in new_cam_tracks:
                new_cam_tracks[p]["keyframes"] = sorted(
                    new_cam_tracks[p]["keyframes"], key=lambda k: k["time"])

    # ---- 3) track reconstruction ----
    new_tracks = []
    for t in proj["timeline"]["tracks"]:
        tid = t["targetId"]
        if tid == CAMERA_TARGET and t["property"] in new_cam_tracks:
            new_tracks.append(new_cam_tracks[t["property"]])
        elif t["property"] == "opacity" and tid in new_opacity_tracks:
            new_tracks.append({
                "id": t["id"], "targetId": tid,
                "targetType": t.get("targetType", "element"),
                "property": "opacity", "enabled": True,
                "keyframes": new_opacity_tracks[tid],
            })
        else:
            new_tracks.append(t)

    proj["authoring"]["actions"] = new_actions
    proj["authoring"]["timelineRevision"] = proj["authoring"].get("timelineRevision", 1) + 1
    proj["authoring"]["documentRevision"] = proj["authoring"].get("documentRevision", 1) + 1
    proj["timeline"]["tracks"] = new_tracks
    proj["timeline"]["duration"] = clip_end + 1000
    proj["playback"]["clipStart"] = 0
    proj["playback"]["clipEnd"] = clip_end

    out = Path(args.out)
    out.write_text(json.dumps(proj, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"written: {out}")
    print(f"clipEnd: {clip_end} ms | timeline duration: {clip_end + 1000} ms")
    print(f"actions: {len(new_actions)} | tracks: {len(new_tracks)} | camera segments: {len(segs) if segs else 0}")


if __name__ == "__main__":
    main()
