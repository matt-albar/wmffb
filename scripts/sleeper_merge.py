"""Merge scripts/sleeper_<season>.json (from fetch_sleeper.py) into the site data. Used by build_data.py."""
import json, os
from collections import defaultdict


def load(here, season):
    p = os.path.join(here, f"sleeper_{season}.json")
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None


def apply_weekly(W, S):
    """Replace a season's hand-copied weekly scores/results with Sleeper's final games."""
    fin = [g for g in S["games"] if g["final"] and g["week"] < S["playoffWeekStart"]]
    if not fin:
        return
    nwk = max(g["week"] for g in fin)
    sc = {m: [None] * nwk for m in W["scores"]}
    res = {m: [None] * nwk for m in W["scores"]}
    for g in fin:
        i = g["week"] - 1
        sc[g["a"]][i] = g["ap"]; sc[g["b"]][i] = g["bp"]
        ra = 1 if g["ap"] > g["bp"] else 0.5 if g["ap"] == g["bp"] else 0
        res[g["a"]][i] = ra; res[g["b"]][i] = 1 - ra
    W["scores"], W["results"] = sc, res


def merge_h2h(order, grid, S):
    grid = [row[:] for row in grid]

    def bump(i, j, k):
        parts = [int(x) for x in grid[i][j].split("-")]
        parts += [0] * (3 - len(parts))
        parts[k] += 1
        grid[i][j] = f"{parts[0]}-{parts[1]}" + (f"-{parts[2]}" if parts[2] else "")

    for g in S["games"]:
        if not g["final"] or g["week"] >= S["playoffWeekStart"]:
            continue
        i, j = order.index(g["a"]), order.index(g["b"])
        if g["ap"] > g["bp"]: bump(i, j, 0); bump(j, i, 1)
        elif g["ap"] < g["bp"]: bump(i, j, 1); bump(j, i, 0)
        else: bump(i, j, 2); bump(j, i, 2)
    return grid


def _norm(n):
    return n.lower().replace(".", "").replace(" jr", "").replace(" iii", "").replace(" ii", "").strip()


def section(S, keepers):
    P = S["players"]
    keep = [(m, _norm(n)) for m, n, *_ in keepers]

    def is_keeper(mgr, pid):
        n = _norm(P[pid]["n"])
        return any(m == mgr and (kn == n or (kn.split()[-1] == n.split()[-1] and kn[0] == n[0])) for m, kn in keep)

    picks = sorted(S["draft"]["picks"], key=lambda p: p["pick"])
    for i, p in enumerate(sorted(picks, key=lambda p: -p["pts"])):
        p["ptsRank"] = i + 1
    by_pos = defaultdict(list)
    for p in sorted(picks, key=lambda p: -p["pts"]):
        by_pos[P[p["pid"]]["pos"]].append(p["pid"])
    draft_order_pos = defaultdict(list)
    for p in picks:
        draft_order_pos[P[p["pid"]]["pos"]].append(p["pid"])
    draft = []
    for p in picks:
        pl = P[p["pid"]]
        draft.append({"pick": p["pick"], "round": p["round"], "slot": p["slot"], "mgr": p["mgr"],
                      "pts": p["pts"], "gp": p["gp"], "ptsRank": p["ptsRank"],
                      "player": pl["n"], "pos": pl["pos"], "nfl": pl["tm"],
                      "posRank": by_pos[pl["pos"]].index(p["pid"]) + 1,
                      "posDraft": draft_order_pos[pl["pos"]].index(p["pid"]) + 1,
                      "value": draft_order_pos[pl["pos"]].index(p["pid"]) - by_pos[pl["pos"]].index(p["pid"]),
                      "keeper": is_keeper(p["mgr"], p["pid"])})

    roster_of = {s["mgr"]: set(s["roster"]) for s in S["standings"]}
    grades = []
    for m in roster_of:
        mine = [d for d in draft if d["mgr"] == m]
        pids = [p["pid"] for p in picks if p["mgr"] == m]
        grades.append({"mgr": m, "draftPts": round(sum(d["pts"] for d in mine), 1),
                       "top5": round(sum(sorted((d["pts"] for d in mine), reverse=True)[:5]), 1),
                       "stillRostered": sum(1 for p in pids if p in roster_of[m]),
                       "best": max(mine, key=lambda d: d["pts"])["player"],
                       "steal": max((d for d in mine if d["round"] > 1), key=lambda d: d["value"])["player"]})

    last = S["lastFinalWeek"]
    fin = [l for l in S["lineups"] if l["week"] <= last]
    opt = {(l["week"], l["mgr"]): l["optimal"] for l in fin}
    eff = {}
    for m in roster_of:
        mine = [l for l in fin if l["mgr"] == m]
        pts = sum(l["pts"] for l in mine); o = sum(l["optimal"] for l in mine)
        cost = 0
        for g in S["games"]:
            if not g["final"]: continue
            if g["a"] == m and g["ap"] < g["bp"] and opt[(g["week"], m)] > g["bp"]: cost += 1
            if g["b"] == m and g["bp"] < g["ap"] and opt[(g["week"], m)] > g["ap"]: cost += 1
        eff[m] = {"pts": round(pts, 1), "opt": round(o, 1), "benchLoss": round(o - pts, 1),
                  "eff": round(pts / o, 4) if o else None, "weeks": len(mine),
                  "perfect": sum(1 for l in mine if l["optimal"] - l["pts"] < 0.01), "costWins": cost}

    trades = [{"week": t["week"], "sides": [{"mgr": m, "got": [f"{P[x]['n']} ({P[x]['pos']})" for x in v["got"]],
                                             "gotPts": round(sum(P[x]["pts"] for x in v["got"]), 1)}
                                            for m, v in t["sides"].items()]} for t in S["trades"]]
    return {"leagueId": S["leagueId"], "season": S["season"], "fetched": S["fetched"],
            "currentWeek": S["currentWeek"], "lastFinalWeek": last, "playoffWeekStart": S["playoffWeekStart"],
            "teamNames": S["teamNames"], "rosterIds": S.get("rosterIds", {}), "games": S["games"],
            "standings": [{k: v for k, v in x.items() if k != "roster"} for x in S["standings"]],
            "draft": draft, "draftRounds": S["draft"]["rounds"], "draftGrades": grades,
            "efficiency": eff, "trades": trades, "txnCounts": S["txnCounts"],
            "topAdds": [{"player": P[a["pid"]]["n"], "pos": P[a["pid"]]["pos"], "n": a["n"], "pts": P[a["pid"]]["pts"]} for a in S["topAdds"]],
            "rosters": {m: sorted(([P[p]["n"], P[p]["pos"], P[p]["pts"]] for p in r), key=lambda x: -x[2]) for m, r in roster_of.items()}}
