"""Stamps index.html so browsers always load matching files after an update.

GitHub Pages lets browsers keep files for 10 minutes. Without this, a visit
right after an update can mix new and old files and the page breaks. This
adds a short fingerprint (?v=...) to the stylesheet and every script, so a
changed file gets a new address and the browser fetches it fresh.

Run it before committing:  py stamp.py
"""

import hashlib
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).parent
INDEX = ROOT / "index.html"


def fp(rel):
    return hashlib.sha1((ROOT / rel).read_bytes()).hexdigest()[:8]


modules = ["config.js", "vendor/chess.js", *sorted(f"js/{p.name}" for p in (ROOT / "js").glob("*.js"))]
imports = {f"./{m}": f"./{m}?v={fp(m)}" for m in modules}
block = (
    "<!-- stamp:start (written by stamp.py — don't edit by hand) -->\n"
    f'  <script type="importmap">{json.dumps({"imports": imports}, indent=None)}</script>\n'
    "  <!-- stamp:end -->"
)

html = INDEX.read_text(encoding="utf-8")
if "<!-- stamp:start" in html:
    html = re.sub(r"<!-- stamp:start.*?<!-- stamp:end -->", lambda _: block, html, flags=re.S)
else:
    html = html.replace("</head>", f"  {block}\n</head>", 1)
html = re.sub(r'href="styles\.css(\?v=\w+)?"', f'href="styles.css?v={fp("styles.css")}"', html)
html = re.sub(r'src="js/app\.js(\?v=\w+)?"', f'src="js/app.js?v={fp("js/app.js")}"', html)
INDEX.write_text(html, encoding="utf-8")
print(f"stamped {len(modules)} scripts and styles.css")
