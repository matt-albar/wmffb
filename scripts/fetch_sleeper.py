"""Pull the current season from the Sleeper public API into scripts/sleeper_<season>.json.

No login needed: Sleeper's read API is public. Run weekly, then run build_data.py.
    python scripts/fetch_sleeper.py
"""
import json, os, urllib.request
from collections import Counter, defaultdict

LEAGUE_ID = "1389635907899912192"
# Sleeper display name -> league manager key (verified against Stats Corner week-1 scores)
SLEEPER_USERS = {
    "Gekthegecko": "Matt", "chrisalbar": "Chris", "sdtimms": "Sean", "SclShahin": "Stephen",
    "CShee329": "Conor", "jverblaauw": "Jason", "TRW7281": "Thomas", "DTown7993": "Dan",
    "awis8": "Alyssa", "Schluppo": "Jayce", "Nickolacola": "Nick", "SMariani723": "Steve",
}
HERE = os.path.dirname(os.path.abspath(__file__))
API = "https://api.sleeper.app/v1"


def get(path):
    req = urllib.request.Request(API + path, headers={"User-Agent": "wmffb-site"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def main():
    league = get(f"/league/{LEAGUE_ID}")
    season = league["season"]
    state = get("/state/nfl")
    users = get(f"/league/{LEAGUE_ID}/users")
    rosters = get(f"/league/{LEAGUE_ID}/rosters")
    uid2mgr = {u["user_id"]: SLEEPER_USERS.get(u["display_name"], u["display_name"]) for u in users}
    team_names = {uid2mgr[u["user_id"]]: (u.get("metadata") or {}).get("team_name") or u["display_name"] for u in users}
    rid2mgr = {r["roster_id"]: uid2mgr.get(r["owner_id"]) for r in rosters}
    scoring = league["scoring_settings"]
    slots = [p for p in league["roster_positions"] if p != "BN"]

    cur_week = state["week"] if state["season"] == season and state["season_type"] == "regular" else 18
    last_done = cur_week - 1  # weeks before the current NFL week are final
    weeks = {}
    for w in range(1, min(cur_week, 17) + 1):
        m = get(f"/league/{LEAGUE_ID}/matchups/{w}")
        if m:
            weeks[w] = m

    picks = get(f"/draft/{league['draft_id']}/picks")
    draft = get(f"/draft/{league['draft_id']}")
    txns = [t for w in range(1, 18) for t in get(f"/league/{LEAGUE_ID}/transactions/{w}")]
    stats = get(f"/stats/nfl/regular/{season}?season_type=regular")
    players_all = get("/players/nfl")  # ~15 MB; only the players we reference are kept

    def pts(pid):
        st = stats.get(pid) or {}
        return round(sum(v * scoring[k] for k, v in st.items() if k in scoring), 2)

    ref = set()
    # ---- matchups, with optimal-lineup ("points left on bench") per team-week
    games, lineup = [], []
    for w, ms in weeks.items():
        by = defaultdict(list)
        for m in ms:
            by[m["matchup_id"]].append(m)
            ref.update(m.get("players") or [])
            # optimal lineup from this week's players_points
            pp = m.get("players_points") or {}
            pool = sorted(((pp.get(p, 0), p) for p in (m.get("players") or [])), reverse=True)
            used, best = set(), 0.0
            order = sorted(slots, key=lambda s: {"FLEX": 1, "SUPER_FLEX": 2}.get(s, 0))
            for s in order:
                ok = {"FLEX": {"RB", "WR", "TE"}, "SUPER_FLEX": {"QB", "RB", "WR", "TE"}}.get(s, {s})
                for v, p in pool:
                    pos = (players_all.get(p) or {}).get("position") or ("DEF" if not p.isdigit() else "")
                    if p not in used and pos in ok:
                        used.add(p); best += v; break
            lineup.append({"week": w, "mgr": rid2mgr[m["roster_id"]], "pts": m["points"], "optimal": round(best, 2),
                           "starters": m.get("starters") or [], "startersPoints": m.get("starters_points") or []})
        for mid, pair in by.items():
            if mid is None or len(pair) != 2:
                continue
            a, b = pair
            games.append({"week": w, "final": w <= last_done, "a": rid2mgr[a["roster_id"]], "ap": a["points"],
                          "b": rid2mgr[b["roster_id"]], "bp": b["points"]})

    # ---- draft
    draft_out = []
    for p in picks:
        pid = p["player_id"]; ref.add(pid)
        draft_out.append({"pick": p["pick_no"], "round": p["round"], "slot": p["draft_slot"],
                          "mgr": rid2mgr.get(p["roster_id"]), "pid": pid, "pts": pts(pid),
                          "gp": (stats.get(pid) or {}).get("gp", 0),
                          "injAtDraft": (p.get("metadata") or {}).get("injury_status") or None})

    # ---- weekly availability of drafted players (for injury luck).
    # Sleeper's per-week stats list every player whose team played that week, with the
    # player's injury status as of that week. No entry = team on bye (or no NFL team).
    drafted = {p["pid"] for p in draft_out}
    avail = {pid: [] for pid in drafted}
    for w in range(1, min(last_done, 18) + 1):
        req = urllib.request.Request(f"https://api.sleeper.com/stats/nfl/{season}/{w}?season_type=regular",
                                     headers={"User-Agent": "wmffb-site"})
        with urllib.request.urlopen(req, timeout=60) as r:
            rows = json.load(r)
        for x in rows:
            pid = x.get("player_id")
            if pid in drafted and x.get("team"):
                avail[pid].append([w, 1 if (x.get("stats") or {}).get("gp") else 0,
                                   (x.get("player") or {}).get("injury_status")])

    # ---- preseason half-PPR ADP from Sleeper (frozen once the season starts)
    q = "&".join(f"position[]={x}" for x in ["QB", "RB", "WR", "TE", "K", "DEF"])
    req = urllib.request.Request(f"https://api.sleeper.com/projections/nfl/{season}?season_type=regular&{q}",
                                 headers={"User-Agent": "wmffb-site"})
    with urllib.request.urlopen(req, timeout=60) as r:
        adp = {x["player_id"]: (x.get("stats") or {}).get("adp_half_ppr") for x in json.load(r)}
    for d in draft_out:
        v = adp.get(d["pid"])
        d["adp"] = v if v and v < 999 else None

    # ---- transactions
    counts = defaultdict(Counter)
    adds = Counter()
    add_log = []
    trades = []
    for t in txns:
        if t["status"] != "complete":
            continue
        for rid in t.get("roster_ids") or []:
            counts[rid2mgr.get(rid)][t["type"]] += 1
        for pid in (t.get("adds") or {}):
            if t["type"] in ("waiver", "free_agent"):
                adds[pid] += 1; ref.add(pid)
                add_log.append({"week": t["leg"], "mgr": rid2mgr.get(t["adds"][pid]), "pid": pid, "type": t["type"],
                                "bid": (t.get("settings") or {}).get("waiver_bid")})
        if t["type"] == "trade":
            sides = defaultdict(lambda: {"got": [], "gave": []})
            for pid, rid in (t.get("adds") or {}).items():
                sides[rid2mgr[rid]]["got"].append(pid); ref.add(pid)
            for pid, rid in (t.get("drops") or {}).items():
                sides[rid2mgr[rid]]["gave"].append(pid); ref.add(pid)
            trades.append({"week": t["leg"], "created": t["created"], "sides": dict(sides),
                           "picks": [{"season": d["season"], "round": d["round"], "to": rid2mgr.get(d["owner_id"])} for d in t.get("draft_picks") or []]})

    standings = [{"mgr": rid2mgr[r["roster_id"]], "team": team_names.get(rid2mgr[r["roster_id"]]),
                  "w": r["settings"].get("wins", 0), "l": r["settings"].get("losses", 0), "t": r["settings"].get("ties", 0),
                  "pf": r["settings"].get("fpts", 0) + r["settings"].get("fpts_decimal", 0) / 100,
                  "pa": r["settings"].get("fpts_against", 0) + r["settings"].get("fpts_against_decimal", 0) / 100,
                  "roster": r.get("players") or []} for r in rosters]
    for s in standings:
        ref.update(s["roster"])

    players = {}
    for pid in ref:
        p = players_all.get(pid) or {}
        players[pid] = {"n": p.get("full_name") or (f"{p.get('first_name','')} {p.get('last_name','')}".strip() or pid),
                        "pos": p.get("position") or "DEF", "tm": p.get("team") or "", "pts": pts(pid),
                        "gp": (stats.get(pid) or {}).get("gp", 0)}

    out = {"season": int(season), "leagueId": LEAGUE_ID, "currentWeek": cur_week, "lastFinalWeek": last_done,
           "fetched": state.get("season") and __import__("datetime").date.today().isoformat(),
           "playoffWeekStart": league["settings"].get("playoff_week_start", 15),
           "teamNames": team_names, "rosterIds": {str(k): v for k, v in rid2mgr.items()}, "standings": standings, "games": games, "lineups": lineup,
           "draft": {"rounds": draft["settings"].get("rounds"), "type": draft.get("type"), "startTime": draft.get("start_time"), "picks": draft_out},
           "txnCounts": {m: dict(c) for m, c in counts.items()},
           "topAdds": [{"pid": p, "n": n} for p, n in adds.most_common(15)], "adds": add_log,
           "trades": trades, "players": players, "availability": avail}
    path = os.path.join(HERE, f"sleeper_{season}.json")
    json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {path}: {len(games)} games, {len(draft_out)} picks, {len(trades)} trades, last final week {last_done}")


if __name__ == "__main__":
    main()
