"""Add monthly GitHub commit counts as evidence. Usage:
python import_github_commits.py [--map repo-map.json] [--skills ../skills.json] [--author Greiye] [--since 2026-11-01] [--dry-run]
Auth: GITHUB_TOKEN env (CI) or the gh CLI. One evidence entry per repo per month per skill; re-running updates it.
Provenance: ai-directed when most commits are by Claude or carry a Claude Co-Authored-By trailer, else self-reported."""
import argparse, collections, json, os, pathlib, subprocess, urllib.request, datetime
here = pathlib.Path(__file__).parent
ap = argparse.ArgumentParser()
ap.add_argument("--map", default=str(here / "repo-map.json")); ap.add_argument("--skills", default=str(here.parent / "skills.json"))
ap.add_argument("--author", default="Greiye"); ap.add_argument("--since", default=(datetime.date.today() - datetime.timedelta(days=90)).isoformat())
ap.add_argument("--dry-run", action="store_true")
a = ap.parse_args()

def api(path):
    tok = os.environ.get("GITHUB_TOKEN")
    if tok:
        req = urllib.request.Request("https://api.github.com/" + path, headers={"Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json"})
        with urllib.request.urlopen(req, timeout=30) as r: return json.load(r)
    return json.loads(subprocess.run(["gh", "api", path], capture_output=True, text=True, check=True).stdout)

def commits(repo):
    out, page = [], 1
    while page <= 10:
        batch = api(f"repos/{repo}/commits?since={a.since}T00:00:00Z&per_page=100&page={page}")
        if not batch: break
        out += batch; page += 1
        if len(batch) < 100: break
    return out

def is_ai(c):
    name = ((c.get("commit") or {}).get("author") or {}).get("name", "")
    msg = (c.get("commit") or {}).get("message", "")
    return name.lower().startswith("claude") or "co-authored-by: claude" in msg.lower()

def mine(c):
    login = ((c.get("author") or {}).get("login") or "").lower()
    comm = ((c.get("committer") or {}).get("login") or "").lower()
    return a.author.lower() in (login, comm) or is_ai(c)

rmap = {k: v for k, v in json.loads(pathlib.Path(a.map).read_text()).items() if not k.startswith("_")}
d = json.loads(pathlib.Path(a.skills).read_text()); by = {s["id"]: s for s in d["skills"]}
added = updated = 0; problems = []
for repo, ids in rmap.items():
    try: cs = [c for c in commits(repo) if mine(c)]
    except Exception as e: problems.append(f"{repo}: {type(e).__name__}"); continue
    months = collections.defaultdict(list)
    for c in cs: months[c["commit"]["author"]["date"][:7]].append(c)
    for m, mc in months.items():
        ai = sum(map(is_ai, mc)); last = max(c["commit"]["author"]["date"][:10] for c in mc)
        key = f"github:{repo}:{m}"
        e = {"date": last, "type": "commit", "provenance": "ai-directed" if ai * 2 >= len(mc) else "self-reported",
             "note": f"{len(mc)} commits ({ai} with Claude) in {repo}, {m}", "link": f"https://github.com/{repo}/commits?author={a.author}", "source_key": key}
        for sid in ids:
            s = by.get(sid)
            if not s: continue
            old = next((x for x in s["evidence"] if x.get("source_key") == key), None)
            if old: old.update(e); updated += 1
            else: s["evidence"].append(e); added += 1
print(f"added {added}, updated {updated}"); [print("!", p) for p in problems]
if not a.dry_run: pathlib.Path(a.skills).write_text(json.dumps(d, indent=1, ensure_ascii=False))
