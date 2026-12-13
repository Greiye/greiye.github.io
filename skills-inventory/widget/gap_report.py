"""Gap report for a role profile. Usage: python gap_report.py roles/systems-engineer.json [skills.json] [out.md]"""
import json, sys, pathlib
here = pathlib.Path(__file__).parent
role_p = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else here.parent / "roles" / "systems-engineer.json"
skills_p = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else here.parent / "skills.json"
out_p = pathlib.Path(sys.argv[3]) if len(sys.argv) > 3 else role_p.with_name(role_p.stem + "-gap.md")
role, d = json.loads(role_p.read_text()), json.loads(skills_p.read_text())
by = {s["id"]: s for s in d["skills"]}
rows, have, need = [], 0, 0
for r in role["skills"]:
    s = by.get(r["id"])
    if not s: continue
    lv, cl, t = s.get("level") or 0, s.get("claimed_level") or 0, r["target"]
    have += min(lv, t); need += t
    nxt = (s.get("tests") or [{}])[0].get("test_name") or ("dated proof at level %d (see rubric)" % (lv + 1))
    rows.append((t - lv, s["skill"], lv, cl, t, r["why"], nxt if lv < t else "met"))
for u in role.get("untracked", []): need += u["target"]
rows.sort(key=lambda x: -x[0])
pct = round(100 * have / need) if need else 0
L = [f"# Gap report: {role['role']}", "", f"Target date {role.get('target_date','')}. Generated {d.get('updated','')} from skills.json and the role profile.", "",
     f"**Readiness: {pct}%** ({have} of {need} target levels verified, untracked skills count as 0).", "",
     "| Skill | Verified | Self-estimate | Target | Gap | Why it matters | Next evidence |", "|---|---|---|---|---|---|---|"]
L += [f"| {n} | {lv} | {cl} | {t} | {max(g,0)} | {w} | {x} |" for g, n, lv, cl, t, w, x in rows]
if role.get("untracked"):
    L += ["", "## Needed but not tracked yet", ""] + [f"- {u['skill']} (target {u['target']})" for u in role["untracked"]]
out_p.write_text("\n".join(L) + "\n"); print(out_p, pct, "%")
