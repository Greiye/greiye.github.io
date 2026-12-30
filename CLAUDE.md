# CLAUDE.md

## Token rules
- Missing goal, file, error or done condition: ask once, max 3 questions, before starting
- Reuse first: this repo > my other repos > online. Max 3 searches; skip for edits under ~20 lines
- From scratch only if nothing fits; say why in one line
- Multi-file work: plan of 5 lines or fewer, then wait for OK
- Search within files; read only needed ranges
- Output diffs/edits only; no full-file reprints, no recap
- Run only tests covering the change
- Stop after 2 failed fixes; report findings
- No subagents unless asked
