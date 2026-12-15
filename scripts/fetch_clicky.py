"""Pull every completed WMFFB draft from ClickyDraft's public share boards.

Writes scripts/clicky_drafts.json:
  {year: {"teams": [{"slot", "team", "user"}], "picks": [[round, slot, keeper, name, pos, nfl], ...]}}
"""
import html
import json
import os
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))

# (year, league id, instance id), from the ClickyDraft "Old Drafts" list
DRAFTS = [
    (2017, 90303, 90327), (2018, 101944, 101968), (2019, 161382, 161406),
    (2020, 179640, 179664), (2021, 202351, 202375), (2022, 223139, 223163),
    (2023, 244407, 244431), (2024, 258196, 258220), (2025, 281704, 281728),
]
BASE = "https://clickydraft.com/draftapp"


def get(url):
    # curl rather than urllib: Python's TLS stack fails the handshake with this server
    return subprocess.run(["curl", "-sfL", "-A", "wmffb-history/1.0", url],
                          capture_output=True, check=True).stdout.decode("utf-8")


def grab(page, key):
    """Return the JSON array that follows "key": in the board page."""
    i = page.index('"%s":[' % key) + len(key) + 3
    depth, j = 0, i
    while True:
        c = page[j]
        if c == "[":
            depth += 1
        elif c == "]":
            depth -= 1
            if depth == 0:
                return json.loads(page[i:j + 1])
        j += 1


out = {}
for year, lg, ins in DRAFTS:
    page = get(f"{BASE}/board/{ins}")
    teams = grab(page, "fantasyTeams")
    users = {u["id"]: u["userName"] for u in grab(page, "leagueUsers")}
    slot = {t["id"]: t["draftPosition"] for t in teams}
    picks = json.loads(get(f"{BASE}/leagues/{lg}/league-instances/{ins}/picks"))
    rows = []
    for p in picks:
        d = p.get("draftablePlayer")
        if not d:
            continue
        name = html.unescape(f'{d["firstName"]} {d["lastName"]}').strip()
        rows.append([p["round"], p["posInRound"], slot[p["fantasyTeamId"]], 1 if p["keeper"] else 0,
                     name, (d["positions"] or ["?"])[0], d.get("teamAbbr") or ""])
    rows.sort(key=lambda r: (r[0], r[1]))
    out[year] = {
        "teams": sorted(({"slot": t["draftPosition"], "team": t["teamName"].strip(),
                          "user": users.get(t["leagueUserId"], "")} for t in teams), key=lambda t: t["slot"]),
        "picks": rows,
    }
    print(year, len(teams), "teams,", len(rows), "picks,", sum(r[3] for r in rows), "keepers")

json.dump(out, open(os.path.join(HERE, "clicky_drafts.json"), "w", encoding="utf-8"), separators=(",", ":"))
