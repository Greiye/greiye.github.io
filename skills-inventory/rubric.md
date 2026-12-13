# Skill level rubric (v1 draft, 2026-12-13)
Every level needs evidence. No evidence means unrated, whatever the estimate says.

| Level | Name | What it means | Evidence required |
|---|---|---|---|
| 1 | Aware | Studied it or tried it once; can't do it alone yet | Dated note, log entry or course link |
| 2 | Assisted | Shipped something with AI or tutorial help | Commit, repo, page or screenshot, provenance `ai-directed` |
| 3 | Independent | Did it without AI on your own project and can explain how it works | `hand-built` artifact + written explanation or debug log |
| 4 | Applied | Repeated on 2+ projects, or used by someone else with a measured result | 3+ dated entries across 2+ projects, one with a metric or user |
| 5 | Proven | Validated by a third party, or you taught it | Cert, job duty, peer/code review, published work used by others, or a lesson you gave |

## Rules
- `level` is the verified level: the highest level whose evidence exists. `claimed_level` is your estimate (old 1-10 rating ÷ 2, rounded up). The gap between them is the to-do list.
- Provenance on each evidence entry: `hand-built`, `ai-directed`, `ai-generated`, `self-reported`, `third-party`.
- `self-reported` evidence caps a skill at level 1 until a link or file backs it.
- Mental, fitness, financial and social skills follow the same ladder. Evidence there is a log, a measurement (mile time, lift, savings rate) or third-party feedback.
- Add one `history` entry per month when the level changes. That is what the growth chart reads.

## Mapping from the old 1-10 estimates
1-2 → 1 · 3-4 → 2 · 5-6 → 3 · 7-8 → 4 · 9-10 → 5 (as `claimed_level` only).

## Tested evidence (v1.1 draft)
A `test` evidence entry is a dated score from a repeatable test: a practice quiz, coding kata, CTF, debug exercise, timed focus block or calibration quiz. It records `test_name`, `score`, `max_score`, `ai_allowed` and `timed_minutes`.

- A no-AI (`ai_allowed: false`) test passed at a set bar counts as level 3 evidence. A timed no-AI test repeated on 3+ months with improvement counts toward level 4.
- AI-allowed tests count as level 2 at most.
- **Gain = latest score vs first (baseline) score on the same test.** Each month's best score goes in `history[].test_score`, so the before/after is visible per skill.
- Retake the same test monthly. Changing the test resets the baseline.
- Suggested tests per skill are in each skill's `tests` list in skills.json (mental skills seeded first).

## Evidence outside work (v1.2 draft)
The same 1–5 ladder covers every area. A level needs evidence of the kinds below.

| Area | Evidence that counts | Level 3+ needs | Level 5 needs |
|---|---|---|---|
| Fitness | Dated benchmark retests (push-ups, pull-ups, bench/squat/deadlift, mile), workout log, training video or photo, sparring/competition record | Retest on video or app export, not memory | Competition result or coach/trainer sign-off |
| Mental | No-AI quiz-app scores, timed focus blocks, katas, calibration quiz | No-AI timed test at a set bar | Exam/cert score, or you taught it |
| Financial | Monthly savings rate, budget variance, bot edge over 200 trades, portfolio vs index | 3 months of exports, not estimates | Third-party record (lender, employer offer, audited result) |
| Social | Support-log ratings, recorded demo, peer feedback, doc followed without help | Feedback from someone else | Reference, manager review, or mentoring someone |

- Baselines from the Nov 11 inventories are logged as `self-reported` tests. Each retest with proof (video, app export, sign-off) replaces "self-reported" and moves the skill up.
- Evidence types added: `competition`, `sign-off`.

## Privacy
- Public by default: technical only.
- Private by default: fitness, mental, financial, social. They stay in the project files and are never pushed.
- Set `"public": true` on one skill to publish just that skill (e.g. Mile run or Focus). Financial amounts should stay private; publish only a percent or a level if at all.
