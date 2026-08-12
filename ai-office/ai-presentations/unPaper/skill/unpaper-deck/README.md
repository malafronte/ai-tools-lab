# unPaper deck skill (Claude Code)

Gives Claude Code (or any harness that reads Claude skills) the ability to
write unPaper HTML decks natively: one self-contained file that prints to a
perfect 16:9 PDF and converts to fully editable PowerPoint at
[unpaper.ai](https://www.unpaper.ai).

## Install

Copy this folder into your Claude Code skills directory:

```bash
cp -r claude-skill ~/.claude/skills/unpaper-deck
```

Then in any session: `/unpaper-deck make me a 10-slide deck about …` — or
just ask for slides; the skill triggers on deck/presentation requests.

## What's inside

- `SKILL.md` — the instructions (hand-written).
- `rules.md` — the format contract (GENERATED from the product; do not edit).
- `templates/` — the four starter templates (GENERATED copies).

## Versioning

`rules.md` carries the prompt generation (v3) and its build date. The
canonical source of truth is [unpaper.ai/llms-full.txt](https://www.unpaper.ai/llms-full.txt);
this package is regenerated from the product repo (`npm run agents:build`)
whenever the rules or templates change — check the date in `rules.md` if in
doubt.

unPaper is a product of reHeritage GmbH. The dialect is open; anything may
target it.
