"""Add a content hash to the asset links in docs/index.html (style.css?v=abc123) so browsers
fetch new copies after each deploy instead of serving GitHub Pages' 10-minute cached ones.
Run after any change to the site files; build_data.py runs it automatically."""
import hashlib, os, re

DOCS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs")


def stamp():
    p = os.path.join(DOCS, "index.html")
    html = open(p, encoding="utf-8").read()
    for f in ("assets/style.css", "data/league.js", "assets/app.js"):
        h = hashlib.sha1(open(os.path.join(DOCS, f), "rb").read()).hexdigest()[:10]
        html, n = re.subn(r'(["\'])' + re.escape(f) + r'(\?v=[0-9a-f]*)?\1', lambda m: f"{m.group(1)}{f}?v={h}{m.group(1)}", html)
        assert n == 1, (f, n)
    open(p, "w", encoding="utf-8", newline="").write(html)


if __name__ == "__main__":
    stamp()
    print("stamped")
