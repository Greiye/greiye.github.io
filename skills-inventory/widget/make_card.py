"""Build skills-card.svg from ../skills.json (public categories only). Usage: python make_card.py"""
import json, html, pathlib
here = pathlib.Path(__file__).parent
d = json.loads((here.parent / "skills.json").read_text())
pub = set(d.get("visibility", {}).get("public", ["technical"]))
rows = [s for s in d["skills"] if s["category"] in pub and s["status"] != "planned"]
rows.sort(key=lambda s: -(s["level"] or 0))
W, ROW, TOP, LX, BX, SEG = 480, 22, 56, 16, 300, 30
H = TOP + ROW * len(rows) + 28
o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Segoe UI,Helvetica,Arial,sans-serif">',
     '<style>.t{fill:#1f2328}.m{fill:#59636e}@media (prefers-color-scheme:dark){.bg{fill:#0d1117;stroke:#30363d}.t{fill:#e6edf3}.m{fill:#9198a1}.e{stroke:#3d444d}}</style>',
     f'<rect class="bg" x=".5" y=".5" width="{W-1}" height="{H-1}" rx="8" fill="#fff" stroke="#d1d9e0"/>',
     f'<text class="t" x="{LX}" y="28" font-size="16" font-weight="600">Skills (evidence-verified)</text>',
     f'<text class="m" x="{LX}" y="44" font-size="11">Solid = verified level · outline = self-estimate · 1–5 rubric</text>']
for i, s in enumerate(rows):
    y = TOP + i * ROW
    name = s["skill"] if len(s["skill"]) <= 40 else s["skill"][:39] + "…"
    o.append(f'<text class="t" x="{LX}" y="{y+14}" font-size="12">{html.escape(name)}</text>')
    lv, cl = s["level"] or 0, s["claimed_level"] or 0
    for k in range(5):
        x = BX + k * (SEG + 4)
        if k < lv:
            o.append(f'<rect x="{x}" y="{y+4}" width="{SEG}" height="12" rx="2" fill="#2a78d6"/>')
        elif k < cl:
            o.append(f'<rect x="{x+.5}" y="{y+4.5}" width="{SEG-1}" height="11" rx="2" fill="none" stroke="#2a78d6"/>')
        else:
            o.append(f'<rect class="e" x="{x+.5}" y="{y+4.5}" width="{SEG-1}" height="11" rx="2" fill="none" stroke="#d1d9e0"/>')
o.append(f'<text class="m" x="{LX}" y="{H-10}" font-size="10">Updated {d["updated"]} · greiye.github.io/skills-cv</text></svg>')
(here / "skills-card.svg").write_text("\n".join(o))
print(len(rows), "rows")
