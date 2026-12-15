"""RB vs. WR value under each scoring format, 2015-2025.

Writes formats_src.json: {year: {"RB": [[std, half, ppr, gp], ...], "WR": [...]}} for the top 84 at each
position by half-PPR season points (players with at least one game). Points are season totals; the build
turns them into points per game. Source: Sleeper season stats (api.sleeper.app/v1/stats/nfl/regular/{year}),
positions from the Sleeper player database.
"""
import json, os, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "wmffb-site"}
YEARS = range(2015, 2026)
TOP = 84


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
        return json.load(r)


def main():
    players = get("https://api.sleeper.app/v1/players/nfl")
    out = {}
    for y in YEARS:
        raw = get(f"https://api.sleeper.app/v1/stats/nfl/regular/{y}")
        by = {"RB": [], "WR": []}
        for pid, s in raw.items():
            pos = (players.get(pid) or {}).get("position")
            if pos not in by or s.get("pts_std") is None or not s.get("gp"): continue
            std = s["pts_std"]; rec = s.get("rec") or 0
            by[pos].append([round(std, 1), round(std + .5 * rec, 1), round(std + rec, 1), int(s["gp"])])
        out[y] = {p: sorted(v, key=lambda r: -r[1])[:TOP] for p, v in by.items()}
        print(y, {p: len(v) for p, v in out[y].items()})
    json.dump(out, open(os.path.join(HERE, "formats_src.json"), "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
