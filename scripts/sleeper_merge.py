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


# ---- injury luck ---------------------------------------------------------
# A drafted player "misses" a week when his NFL team played and he didn't (byes don't count).
# Each missed game costs the drafting manager what that pick was expected to score per game
# above a waiver replacement: the average points-per-game of players taken in that round
# (non-keepers, 3+ games), smoothed so a later round is never worth more than an earlier one,
# minus the median points-per-game of the league's most-added waiver players.
# Keepers are valued like a pick KEEPER_ROUNDS_EARLIER rounds before their keeper round: the
# round a keeper costs is a discount, not what he's worth.
# Players already out at the draft (IR, PUP, NFI, suspended...) only count games missed after
# they first suit up, since the manager knew about the early absence.
KEEPER_ROUNDS_EARLIER = 3
KNOWN_OUT = {"IR", "PUP", "NFI", "NA", "Out", "Sus", "DNR", "COV"}


def injury_luck(S, picks, draft):
    P, avail = S["players"], S.get("availability") or {}
    last = min(S["lastFinalWeek"], S["playoffWeekStart"] - 1)
    rounds = S["draft"]["rounds"]
    ppg = defaultdict(list)
    for p, d in zip(picks, draft):
        if not d["keeper"] and p["gp"] >= 3:
            ppg[p["round"]].append(p["pts"] / p["gp"])
    rv, run = [], None
    for r in range(1, rounds + 1):
        v = sum(ppg[r]) / len(ppg[r]) if ppg[r] else (run or 0)
        run = v if run is None else min(run, v)
        rv.append(run)
    adds = sorted(P[a["pid"]]["pts"] / P[a["pid"]]["gp"] for a in S["topAdds"] if P[a["pid"]].get("gp", 0) >= 3)
    repl = adds[len(adds) // 2] if adds else 0
    rv = [round(max(0.0, v - repl), 2) for v in rv]

    hits, mgr = [], defaultdict(lambda: {"lost": 0.0, "games": 0, "players": 0, "keeperGames": 0})
    for p, d in zip(picks, draft):
        av = sorted(x for x in avail.get(p["pid"], []) if x[0] <= last)
        missed = [w for w, gp, _ in av if not gp]
        if p.get("injAtDraft") in KNOWN_OUT:
            first = next((w for w, gp, _ in av if gp), None)
            missed = [w for w in missed if first is not None and w > first]
        now = av[-1][2] if av else None
        if not missed or now == "Sus":
            continue
        wt = rv[max(1, p["round"] - (KEEPER_ROUNDS_EARLIER if d["keeper"] else 0)) - 1]
        lost = len(missed) * wt
        m = mgr[p["mgr"]]
        m["lost"] += lost; m["games"] += len(missed); m["players"] += 1
        m["keeperGames"] += len(missed) if d["keeper"] else 0
        hits.append({"player": d["player"], "pos": d["pos"], "mgr": p["mgr"], "round": p["round"], "slot": p["slot"],
                     "keeper": d["keeper"], "missed": len(missed), "weeks": missed, "weight": round(wt, 2),
                     "lost": round(lost, 1), "status": now, "knownAtDraft": p.get("injAtDraft") in KNOWN_OUT})
    managers = {s["mgr"] for s in S["standings"]}
    avg = sum(mgr[m]["lost"] for m in managers) / len(managers)
    out = [{"mgr": m, "lost": round(mgr[m]["lost"], 1), "games": mgr[m]["games"], "players": mgr[m]["players"],
            "keeperGames": mgr[m]["keeperGames"], "luck": round(avg - mgr[m]["lost"], 1)} for m in managers]
    return {"managers": sorted(out, key=lambda x: -x["luck"]), "hits": sorted(hits, key=lambda h: -h["lost"]),
            "roundValue": rv, "replacementPpg": round(repl, 1), "keeperRoundsEarlier": KEEPER_ROUNDS_EARLIER, "throughWeek": last, "avgLost": round(avg, 1)}


# ---- draft retrospective vs. ADP ------------------------------------------
# ADP = Sleeper's preseason half-PPR average draft position (matches league scoring).
#  * Draft-day value = pick - ADP: positive means the player fell to you, negative means a reach.
#  * Expected points = what drafted players at the same position with a similar ADP rank
#    (+/- EXPECT_WINDOW spots in the position's ADP order, the player himself excluded) scored.
#  * Points over ADP = season points - expected points: did the pick beat where the market had him?
# Keepers are scored separately: their slot is a keeper cost, not a draft-day choice.
EXPECT_WINDOW = 2
DDV_CAP = 36


def draft_retro(picks, draft):
    rows = [dict(d, adp=p.get("adp")) for p, d in zip(picks, draft)]
    by_pos = defaultdict(list)
    for r in rows:
        by_pos[r["pos"]].append(r)
    for pos, lst in by_pos.items():
        lst.sort(key=lambda r: (r["adp"] is None, r["adp"] or 0, r["pick"]))
        for i, r in enumerate(lst):
            r["adpPos"] = i + 1
        for i, r in enumerate(lst):
            near = [x["pts"] for j, x in enumerate(lst) if j != i and abs(j - i) <= EXPECT_WINDOW]
            r["expPts"] = round(sum(near) / len(near), 1) if near else r["pts"]
            r["pov"] = round(r["pts"] - r["expPts"], 1)
            r["ddv"] = round(r["pick"] - r["adp"], 1) if r["adp"] is not None else None
    out = [{k: r[k] for k in ("pick", "round", "slot", "mgr", "player", "pos", "nfl", "keeper", "pts", "gp",
                              "adp", "adpPos", "posRank", "expPts", "pov", "ddv")} for r in rows]
    mgrs = defaultdict(list)
    for r in out:
        if not r["keeper"]:
            mgrs[r["mgr"]].append(r)
    summ = []
    for m, lst in mgrs.items():
        # capped at 3 rounds either way so a single deep-sleeper pick doesn't swamp the average
        dd = [max(-DDV_CAP, min(DDV_CAP, r["ddv"])) for r in lst if r["ddv"] is not None]
        summ.append({"mgr": m, "picks": len(lst), "pov": round(sum(r["pov"] for r in lst), 1),
                     "ddv": round(sum(dd) / len(dd), 1) if dd else 0,
                     "reaches": sum(1 for x in dd if x <= -12), "falls": sum(1 for x in dd if x >= 12),
                     "hits": sum(1 for r in lst if r["pov"] > 0),
                     "best": max(lst, key=lambda r: r["pov"])["player"], "worst": min(lst, key=lambda r: r["pov"])["player"]})
    vals = [x["pov"] for x in summ]
    mu = sum(vals) / len(vals); sd = (sum((v - mu) ** 2 for v in vals) / len(vals)) ** 0.5 or 1
    for x in summ:
        z = (x["pov"] - mu) / sd
        x["z"] = round(z, 2)
        x["grade"] = "A" if z >= 1 else "B" if z >= 0.33 else "C" if z >= -0.33 else "D" if z >= -1 else "F"
    return {"picks": out, "managers": sorted(summ, key=lambda x: -x["pov"]), "window": EXPECT_WINDOW, "ddvCap": DDV_CAP,
            "source": "Sleeper preseason half-PPR ADP"}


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
            "efficiency": eff, "injuries": injury_luck(S, picks, draft), "retro": draft_retro(picks, draft) if any(p.get("adp") for p in picks) else None, "trades": trades, "txnCounts": S["txnCounts"],
            "topAdds": [{"player": P[a["pid"]]["n"], "pos": P[a["pid"]]["pos"], "n": a["n"], "pts": P[a["pid"]]["pts"]} for a in S["topAdds"]],
            "rosters": {m: sorted(([P[p]["n"], P[p]["pos"], P[p]["pts"]] for p in r), key=lambda x: -x[2]) for m, r in roster_of.items()}}
