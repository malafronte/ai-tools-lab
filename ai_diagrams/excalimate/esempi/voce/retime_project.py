#!/usr/bin/env python3
"""Retime del progetto Excalimate V2 allineando fade e camera ai timestamp speech.

Legge il progetto originale e sections.json (speech-sync), mappa ogni sezione
ai suoi timestamp e riscala i tempi interni delle azioni proporzionalmente
alla durata parlata. La camera segue le regole della skill:
arriva 250ms prima del contenuto, hold fino a -300ms dalla fine sezione,
pullback finale lento (~2s) e hold di chiusura.

Uso:
    python retime_project.py --project in.excalimate.json --sections sections.json --out out.excalimate.json
"""

import argparse
import hashlib
import json
import re
import uuid
from pathlib import Path

SECTIONS = [
    ("titolo",        re.compile(r"^reveal-title")),
    ("filosofia",     re.compile(r"^s1-")),
    ("multi-zoom",    re.compile(r"^s2-")),
    ("workflow",      re.compile(r"^s3-")),
    ("visual-patterns", re.compile(r"^s4-")),
    ("evidence",      re.compile(r"^s5-")),
]

CAMERA_ARRIVAL_LEAD_MS = 250   # camera arriva 200-300ms prima del contenuto
CAMERA_HOLD_TAIL_MS = 300      # lascia 300ms di coda
FINAL_HOLD_AFTER_SPEECH_MS = 1000
FINAL_PULLBACK_MS = 2000
CLIP_TAIL_MS = 3000            # hold 1s + pullback 2s dopo l'ultima parola
TITLE_REVEAL_MS = 400          # il titolo appare appena inizia la narrazione

# Valori degli shot camera dal progetto originale (framing invariato)
SHOTS = {
    "titolo":        dict(tx=80, ty=-274, scale=0.51),   # non usato: overview in narrazione
    "filosofia":     dict(tx=-410, ty=-92, scale=0.37),
    "multi-zoom":    dict(tx=-410, ty=105, scale=0.34),
    "workflow":      dict(tx=0, ty=-25, scale=0.57),
    "visual-patterns": dict(tx=410, ty=-102, scale=0.34),
    "evidence":      dict(tx=10, ty=252, scale=1.0),
    "overview":      dict(tx=0, ty=0, scale=1.0),
}


def section_of(action_id):
    for name, rx in SECTIONS:
        if rx.match(action_id):
            return name
    raise ValueError(f"azione senza sezione: {action_id}")


def new_kf_id():
    return "kf_" + uuid.uuid4().hex[:10]


def build_camera_times(speech):
    """Ritorna la lista di (time, tx, ty, scale) per il nuovo schedule camera."""
    s = {sec["id"]: sec for sec in speech["sections"]}
    times = [(0, "overview")]
    last_end = max(sec["end_ms"] for sec in speech["sections"])

    for sec_id in ("filosofia", "multi-zoom", "workflow", "visual-patterns", "evidence"):
        arrive = s[sec_id]["start_ms"] - CAMERA_ARRIVAL_LEAD_MS
        hold = s[sec_id]["end_ms"] - CAMERA_HOLD_TAIL_MS
        times.append((arrive, sec_id))
        times.append((hold, sec_id))

    pull_start = last_end + FINAL_HOLD_AFTER_SPEECH_MS
    pull_end = pull_start + FINAL_PULLBACK_MS
    clip_end = speech["total_ms"] + CLIP_TAIL_MS
    times.append((pull_start, "evidence"))
    times.append((pull_end, "overview"))
    times.append((clip_end, "overview"))
    return times, clip_end


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--sections", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    proj = json.loads(Path(args.project).read_text(encoding="utf-8"))
    speech = json.loads(Path(args.sections).read_text(encoding="utf-8"))
    s_by_id = {sec["id"]: sec for sec in speech["sections"]}

    # ---- 1) ritimatura azioni + generazione keyframe opacity ----
    # mappa targetId -> trackId (dal progetto originale, le track opacity sono stabili)
    track_of = {t["targetId"]: t["id"] for t in proj["timeline"]["tracks"]
                if t["property"] == "opacity"}

    new_actions = []
    new_opacity_tracks = {}

    def kf(time, value, easing="easeOut"):
        return {"id": new_kf_id(), "time": int(time), "value": value, "easing": easing}

    for action in proj["authoring"]["actions"]:
        sec_id = section_of(action["id"])
        old_start = action["timing"]["startMs"]
        duration = action["timing"]["durationMs"]
        stagger = action["timing"].get("staggerMs", 0)
        speech_sec = s_by_id[sec_id]

        if sec_id == "titolo":
            new_start = TITLE_REVEAL_MS
        else:
            # span interno della sezione nel progetto originale
            starts = [a["timing"]["startMs"] for a in proj["authoring"]["actions"]
                      if section_of(a["id"]) == sec_id]
            old_span_start = min(starts)
            old_span_end = max(a["timing"]["startMs"] + a["timing"]["durationMs"]
                               for a in proj["authoring"]["actions"]
                               if section_of(a["id"]) == sec_id)
            old_span = old_span_end - old_span_start
            speech_dur = speech_sec["end_ms"] - speech_sec["start_ms"]
            scale = speech_dur / old_span if old_span else 1.0
            new_start = speech_sec["start_ms"] + (old_start - old_span_start) * scale

        new_start = int(round(new_start))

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
                "startMs": t0,
                "endMs": t1,
            })

        timing = {
            "startMs": new_start,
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

    proj["authoring"]["actions"] = new_actions
    proj["authoring"]["timelineRevision"] = proj["authoring"].get("timelineRevision", 1) + 1
    proj["authoring"]["documentRevision"] = proj["authoring"].get("documentRevision", 1) + 1

    # ---- 2) camera: nuovo schedule con gli stessi valori di framing ----
    camera_times, clip_end = build_camera_times(speech)
    camera_tracks = {}

    for track in proj["timeline"]["tracks"]:
        if track["targetId"] == "__camera_frame__":
            camera_tracks[track["property"]] = {
                "id": track["id"],
                "targetId": "__camera_frame__",
                "targetType": "element",
                "property": track["property"],
                "enabled": True,
                "keyframes": [],
            }

    for i, (t, shot_name) in enumerate(camera_times):
        shot = SHOTS[shot_name]
        easing = "linear" if i == 0 else "easeInOut"
        for prop, value in (("translateX", shot["tx"]),
                            ("translateY", shot["ty"]),
                            ("scaleX", shot["scale"]),
                            ("scaleY", shot["scale"])):
            camera_tracks[prop]["keyframes"].append(kf(t, value, easing))

    # ---- 3) ricostruzione delle tracce timeline ----
    new_tracks = []
    for track in proj["timeline"]["tracks"]:
        tid = track["targetId"]
        if tid == "__camera_frame__":
            new_tracks.append(camera_tracks[track["property"]])
        elif track["property"] == "opacity" and tid in new_opacity_tracks:
            new_tracks.append({
                "id": track["id"],
                "targetId": tid,
                "targetType": track.get("targetType", "element"),
                "property": "opacity",
                "enabled": True,
                "keyframes": new_opacity_tracks[tid],
            })
        else:
            new_tracks.append(track)

    proj["timeline"]["tracks"] = new_tracks
    proj["timeline"]["duration"] = clip_end + 1000

    # ---- 4) playback ----
    proj["playback"]["clipStart"] = 0
    proj["playback"]["clipEnd"] = clip_end

    # metadata
    proj["metadata"]["updatedAt"] = proj["metadata"].get("updatedAt", "")
    proj["metadata"]["name"] = proj["metadata"].get("name", "") + " (speech-sync)"

    out = Path(args.out)
    out.write_text(json.dumps(proj, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"scritto: {out}")
    print(f"clipEnd: {clip_end} ms | timeline duration: {clip_end + 1000} ms")
    print(f"azioni: {len(new_actions)} | tracce: {len(new_tracks)}")


if __name__ == "__main__":
    main()
