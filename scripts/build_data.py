"""Build docs/data/league.js from the parsed NFL.com history export and the Stats Corner weekly data.

Inputs (in scripts/):
  nfl.json        - parsed NFL.com league-history pages (2015-2025): owners, standings, playoffs, round-1 draft
  weekly_src.py   - weekly scores / results 2020-2026, head-to-head matrix, early members, keepers 2024-2026
  history_src.json - Sleeper season stats + FFC ADP 2015-2025 (fetch_history.py), for draft and keeper grades
  sleeper_2026.json - current season from Sleeper (fetch_sleeper.py); overrides 2026 weekly data

Run:  python scripts/build_data.py
"""
import json, os, statistics as st
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
nfl = json.load(open(os.path.join(HERE, "nfl.json"), encoding="utf-8"))
src = {}
exec(open(os.path.join(HERE, "weekly_src.py"), encoding="utf-8").read(), src)
import sys; sys.path.insert(0, HERE)
import sleeper_merge
SLEEPER = sleeper_merge.load(HERE, 2026)
if SLEEPER:
    sleeper_merge.apply_weekly(src["W"][2026], SLEEPER)

# Pre-2015 titles: All-Time sheet totals minus titles found in the NFL.com export (years not recorded).
PRE2015_TITLES = {"Matt": 1, "Conor": 1, "Jason": 1, "Nick": 1, "Sean": 1}
# 2022: league split the title between the two finalists (per the WMFFB Playoffs deck / All-Time sheet).
SHARED_TITLES = {2022: ["Jason", "Nick"]}


def mgr_key(o):
    if o["mgr"] == "William":
        return "Steve" if o["co"] == "Steve" else "Will"
    return o["mgr"]


seasons = {}
# ---------- full drafts from ClickyDraft (2017-2025) ----------
# fetch_clicky.py saves the boards; team names vary year to year, so map by ClickyDraft account.
CLICKY_USER = {"ALYSSARICCIO": "Alyssa", "ALYSSARICCIO1": "Alyssa", "STEEV": "Stephen", "STEVEEEEEEEEEE": "Stephen",
               "CHRISALBAR": "Chris", "TITOSBURRITOS15": "Conor", "ROLLOTAKESAWALK": "Conor", "DANTOWNSEND9": "Dan",
               "SEANTHESHEEP": "Sean", "TOMWIS728": "Thomas", "TRW7281": "Thomas", "NICKOLACOLA": "Nick",
               "GEKTHEGECKO": "Matt", "JVERBS94": "Jason", "JVERBLAAUW": "Jason", "JAYCEWINANT": "Jayce",
               "DANEWGUY": "Will", "STEVEMARIANI": "Steve"}
NFL_ORDER_UNKNOWN = {2016}   # NFL.com round 1 in team order, and no ClickyDraft board that year
CLICKY = {}
_cp = os.path.join(HERE, "clicky_drafts.json")
if os.path.exists(_cp):
    for ys, d in json.load(open(_cp, encoding="utf-8")).items():
        names = {"Alyssa", "Chris", "Conor", "Dan", "Jason", "Jayce", "Matt", "Nick", "Sean", "Stephen", "Steve", "Thomas", "Will"}
        # a team named after a manager wins over the account (2018: Jason's account drafted for Stephen)
        slot_mgr = {t["slot"]: t["team"] if t["team"] in names else CLICKY_USER[t["user"]] for t in d["teams"]}
        n = len(d["teams"])
        # each pick: [round, overall pick, team's draft slot, keeper, player, pos, NFL team, manager]
        CLICKY[int(ys)] = {"size": n, "slots": slot_mgr,
                           "picks": [[r, (r - 1) * n + s, sl, k, name, {"PK": "K"}.get(pos, pos), nfl, slot_mgr[sl]]
                                     for r, s, sl, k, name, pos, nfl in d["picks"]]}

for ys, r in nfl.items():
    y = int(ys)
    t2m = {t: mgr_key(o) for t, o in r["owners"].items()}
    teams = []
    seeds = {}
    for g in r["games"]:
        if g["kind"] == "champ" and g["week"] == min(x["week"] for x in r["games"]):
            seeds[g["t1"]] = g["s1"]; seeds[g["t2"]] = g["s2"]
    for x in r["regular"]:
        o = r["owners"][x["team"]]
        teams.append({
            "mgr": t2m[x["team"]], "team": x["team"], "w": x["w"], "l": x["l"], "t": x["t"],
            "pf": x["pf"], "pa": x["pa"], "rank": x["rank"], "final": r["final"].get(x["team"]),
            "moves": o["moves"], "trades": o["trades"],
        })
    # playoff seeds: top-6 regular-season rank make the bracket (seed == rank)
    nteams = len(teams)
    games = []
    for g in r["games"]:
        rnd = g["round"]
        if g["kind"] == "consolation" and not rnd.endswith("Game"):
            rnd = "Consolation"
        games.append({"week": g["week"], "kind": g["kind"], "round": rnd,
                      "a": t2m[g["t1"]], "as": g["s1"], "ap": g["p1"],
                      "b": t2m[g["t2"]], "bs": g["s2"], "bp": g["p2"]})
    champ = next(t["mgr"] for t in teams if t["final"] == 1)
    runner = next(t["mgr"] for t in teams if t["final"] == 2)
    draft = [{"pick": p["pick"], "player": p["player"], "pos": p["pos"].split(" - ")[0],
              "nfl": (p["pos"].split(" - ") + [""])[1], "mgr": t2m.get(p["team"], p["team"])}
             for p in r["draft_r1"]]
    order_known = True
    if y in CLICKY:
        # ClickyDraft has the real draft order. NFL.com's export lists 2016-2020 round 1 in team order.
        draft = [{"pick": p[1], "player": p[4], "pos": p[5], "nfl": p[6], "mgr": p[7]} for p in CLICKY[y]["picks"] if p[0] == 1]
    elif y in NFL_ORDER_UNKNOWN:
        order_known = False
        for p in draft: p["pick"] = None
    seasons[y] = {"year": y, "teams": teams, "games": games, "champion": champ, "runnerUp": runner,
                  "sharedTitle": SHARED_TITLES.get(y), "draftR1": draft, "draftOrderKnown": order_known, "size": nteams,
                  "playoffTeams": 6, "regWeeks": 13 if nteams == 10 else 14}

# ---------- all-time aggregates (2015-2025) ----------
agg = defaultdict(lambda: defaultdict(float))
for y, s in seasons.items():
    for t in s["teams"]:
        a = agg[t["mgr"]]
        a["seasons"] += 1; a["w"] += t["w"]; a["l"] += t["l"]; a["t"] += t["t"]
        a["pf"] += t["pf"]; a["pa"] += t["pa"]; a["moves"] += t["moves"]; a["trades"] += t["trades"]
        if t["rank"] <= s["playoffTeams"]: a["playoffs"] += 1
        if t["final"] <= 2: a["finals"] += 1
        if t["final"] <= 3: a["podiums"] += 1
        if t["final"] == s["size"]: a["lastPlace"] += 1
        if t["rank"] == 1: a["regSeasonTitles"] += 1
        a["finishSum"] += t["final"]
    sh = s["sharedTitle"]
    if sh:
        for m in sh: agg[m]["titles"] += 0.5
    else:
        agg[s["champion"]]["titles"] += 1
    for g in s["games"]:
        if g["kind"] != "champ" or "5th" in g["round"] or "3rd" in g["round"]:
            continue
        for me, mp, op in ((g["a"], g["ap"], g["bp"]), (g["b"], g["bp"], g["ap"])):
            if mp > op: agg[me]["pw"] += 1
            elif mp < op: agg[me]["pl"] += 1
for m, n in PRE2015_TITLES.items():
    agg[m]["pre2015Titles"] = n

early = {y: v for y, v in src["EARLY"].items()}
seasons_played = defaultdict(list)
for y, ms in early.items():
    for m in ms: seasons_played[m].append(y)
for y, s in seasons.items():
    for t in s["teams"]: seasons_played[t["mgr"]].append(y)
for t in src["W"][2026]["scores"]: seasons_played[t].append(2026)

managers = []
for m in sorted(set(seasons_played)):
    a = agg.get(m, {})
    g = a.get("w", 0) + a.get("l", 0) + a.get("t", 0)
    yrs = sorted(set(seasons_played[m]))
    names = {s["year"]: next((t["team"] for t in s["teams"] if t["mgr"] == m), None) for s in seasons.values()}
    managers.append({
        "key": m, "years": yrs, "active": 2026 in yrs,
        "seasons15": int(a.get("seasons", 0)), "w": int(a.get("w", 0)), "l": int(a.get("l", 0)), "t": int(a.get("t", 0)),
        "pct": round((a.get("w", 0) + 0.5 * a.get("t", 0)) / g, 4) if g else None,
        "pf": round(a.get("pf", 0), 2), "pa": round(a.get("pa", 0), 2),
        "ppg": round(a.get("pf", 0) / g, 2) if g else None,
        "titles": a.get("titles", 0), "pre2015Titles": a.get("pre2015Titles", 0),
        "finals": int(a.get("finals", 0)), "podiums": int(a.get("podiums", 0)),
        "playoffs": int(a.get("playoffs", 0)), "pw": int(a.get("pw", 0)), "pl": int(a.get("pl", 0)),
        "lastPlace": int(a.get("lastPlace", 0)), "regSeasonTitles": int(a.get("regSeasonTitles", 0)),
        "avgFinish": round(a["finishSum"] / a["seasons"], 2) if a.get("seasons") else None,
        "moves": int(a.get("moves", 0)), "trades": int(a.get("trades", 0)),
        "teamNames": {y: n for y, n in names.items() if n},
    })

# ---------- weekly analytics (2020-2026) ----------
weekly = {}
for y, W in src["W"].items():
    sc, res = W["scores"], W["results"]
    nweeks_reg = min(len([x for x in v if x is not None]) for v in res.values())
    mgrs = list(sc)
    out = {"year": y, "inProgress": W.get("in_progress", False), "regWeeksPlayed": nweeks_reg,
           "scores": sc, "results": res, "teams": {}}
    medians = []
    for wk in range(nweeks_reg):
        week = [sc[m][wk] for m in mgrs]
        medians.append(st.median(week))
    out["weeklyMedian"] = [round(x, 2) for x in medians]
    for m in mgrs:
        s = sc[m][:nweeks_reg]
        apw = apl = 0
        for wk in range(nweeks_reg):
            for o in mgrs:
                if o == m: continue
                if sc[m][wk] > sc[o][wk]: apw += 1
                elif sc[m][wk] < sc[o][wk]: apl += 1
        n_opp = len(mgrs) - 1
        exp_w = apw / n_opp
        act_w = sum(res[m])
        out["teams"][m] = {
            "w": act_w, "l": nweeks_reg - act_w,
            "allPlayW": apw, "allPlayL": apl, "allPlayPct": round(apw / (apw + apl), 4),
            "expW": round(exp_w, 2), "luck": round(act_w - exp_w, 2),
            "pf": round(sum(s), 2), "avg": round(st.mean(s), 2), "sd": round(st.stdev(s), 2),
            "high": max(s), "low": min(s),
            "aboveMedian": sum(1 for wk in range(nweeks_reg) if s[wk] > medians[wk]),
            "topScorer": sum(1 for wk in range(nweeks_reg) if s[wk] == max(sc[o][wk] for o in mgrs)),
            "lowScorer": sum(1 for wk in range(nweeks_reg) if s[wk] == min(sc[o][wk] for o in mgrs)),
        }
    for k in ("playoff_odds", "power_rank"):
        if k in W: out[k] = W[k]
    weekly[y] = out

# single-week records across weekly data (regular season weeks only)
week_scores = []
for y, w in weekly.items():
    for m, arr in w["scores"].items():
        for i, v in enumerate(arr[: w["regWeeksPlayed"]]):
            week_scores.append({"year": y, "week": i + 1, "mgr": m, "pts": v})
week_scores.sort(key=lambda x: -x["pts"])

# playoff games for records
pg = []
for y, s in seasons.items():
    for g in s["games"]:
        if g["kind"] == "champ":
            pg.append({"year": y, **g, "margin": round(abs(g["ap"] - g["bp"]), 2)})

# playoff head-to-head (championship bracket, 2015-2025)
ph2h = defaultdict(lambda: [0, 0])
for g in pg:
    if g["ap"] == g["bp"]: continue
    wnr, lsr = (g["a"], g["b"]) if g["ap"] > g["bp"] else (g["b"], g["a"])
    ph2h[f"{wnr}|{lsr}"][0] += 1
    ph2h[f"{lsr}|{wnr}"][1] += 1

# ---------- transactions vs. winning ----------
# Moves/adds counts differ by platform (NFL.com "moves" vs. Sleeper waiver + free-agent adds),
# so every season is standardized on its own (z-scores within season) before pooling.
import math
def _z(xs):
    m = sum(xs) / len(xs); sd = (sum((x - m) ** 2 for x in xs) / len(xs)) ** 0.5 or 1
    return [(x - m) / sd for x in xs]
def _r(xs, ys):
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    sx = sum((x - mx) ** 2 for x in xs) ** .5; sy = sum((y - my) ** 2 for y in ys) ** .5
    return sxy / (sx * sy) if sx and sy else 0.0
def _ci(r, n):
    if n < 4: return [None, None]
    z = math.atanh(max(-.999, min(.999, r))); se = 1 / math.sqrt(n - 3)
    return [round(math.tanh(z - 1.96 * se), 3), round(math.tanh(z + 1.96 * se), 3)]
def _p(r, n):  # two-sided t-test of r, df = n - 2 (Student t density integrated with Simpson's rule)
    df = n - 2; t = abs(r) * math.sqrt(df / max(1e-12, 1 - r * r))
    c = math.gamma((df + 1) / 2) / (math.sqrt(df * math.pi) * math.gamma(df / 2))
    f = lambda x: c * (1 + x * x / df) ** (-(df + 1) / 2)
    k = 2000; h = t / k
    area = h / 3 * (f(0) + f(t) + sum((4 if i % 2 else 2) * f(i * h) for i in range(1, k)))
    return round(max(0.0, 1 - 2 * area), 4)
txn_rows = []
for y, s_ in sorted(seasons.items()):
    for t in s_["teams"]:
        g = t["w"] + t["l"] + t["t"]
        txn_rows.append({"y": y, "mgr": t["mgr"], "moves": t["moves"], "trades": t["trades"],
                         "w": t["w"], "l": t["l"], "t": t["t"], "wp": round((t["w"] + .5 * t["t"]) / g, 4),
                         "pf": t["pf"], "playoff": t["rank"] <= 6, "src": "NFL.com"})
if SLEEPER:
    tc = SLEEPER["txnCounts"]
    for st in SLEEPER["standings"]:
        m = st["mgr"]; c = tc.get(m, {}); g = st["w"] + st["l"] + st["t"]
        rank = sorted(SLEEPER["standings"], key=lambda x: (-x["w"], -x["pf"])).index(st) + 1
        txn_rows.append({"y": SLEEPER["season"], "mgr": m, "moves": c.get("waiver", 0) + c.get("free_agent", 0),
                         "trades": c.get("trade", 0), "w": st["w"], "l": st["l"], "t": st["t"],
                         "wp": round((st["w"] + .5 * st["t"]) / g, 4) if g else 0, "pf": round(st["pf"], 2),
                         "playoff": rank <= 6, "src": "Sleeper (in progress)"})
by_y = defaultdict(list)
for r_ in txn_rows: by_y[r_["y"]].append(r_)
for y, rows in by_y.items():
    for k, zk in (("moves", "zMoves"), ("wp", "zWp"), ("pf", "zPf"), ("trades", "zTrades")):
        for r_, z in zip(rows, _z([x[k] for x in rows])): r_[zk] = round(z, 3)
    srt = sorted(rows, key=lambda x: x["moves"]); n3 = len(rows) / 3
    for i, r_ in enumerate(srt): r_["tier"] = "Low" if i < n3 else "High" if i >= len(rows) - n3 else "Middle"
def _stat(xk, yk, rows):
    r = _r([x[xk] for x in rows], [x[yk] for x in rows]); n = len(rows)
    return {"r": round(r, 3), "n": n, "ci": _ci(r, n), "p": _p(r, n), "r2": round(r * r, 3)}
per_season = [{"y": y, "n": len(rows), "src": rows[0]["src"], "rWins": round(_r([x["moves"] for x in rows], [x["wp"] for x in rows]), 3),
               "rPf": round(_r([x["moves"] for x in rows], [x["pf"] for x in rows]), 3),
               "avgMoves": round(sum(x["moves"] for x in rows) / len(rows), 1)} for y, rows in sorted(by_y.items())]
tiers = {}
for tname in ("Low", "Middle", "High"):
    rows = [x for x in txn_rows if x["tier"] == tname and x["src"] == "NFL.com"]
    tiers[tname] = {"n": len(rows), "wp": round(sum(x["wp"] for x in rows) / len(rows), 4),
                    "playoff": round(sum(x["playoff"] for x in rows) / len(rows), 4),
                    "moves": round(sum(x["moves"] for x in rows) / len(rows), 1)}
career = defaultdict(lambda: {"z": [], "wp": [], "moves": [], "seasons": 0})
for x in txn_rows:
    c = career[x["mgr"]]; c["z"].append(x["zMoves"]); c["wp"].append(x["zWp"]); c["moves"].append(x["moves"]); c["seasons"] += 1
career_rows = [{"mgr": m, "seasons": c["seasons"], "zMoves": round(sum(c["z"]) / len(c["z"]), 3),
                "zWp": round(sum(c["wp"]) / len(c["wp"]), 3)} for m, c in career.items() if c["seasons"] >= 4]
complete = [x for x in txn_rows if x["src"] == "NFL.com"]
transactions = {"rows": txn_rows, "perSeason": per_season, "tiers": tiers, "career": career_rows,
                "pooled": {"wins": _stat("zMoves", "zWp", txn_rows), "pf": _stat("zMoves", "zPf", txn_rows),
                           "tradesWins": _stat("zTrades", "zWp", txn_rows),
                           "winsComplete": _stat("zMoves", "zWp", complete)},
                "careerR": _stat("zMoves", "zWp", career_rows)}
print("txn pooled", transactions["pooled"], "career", transactions["careerR"], "tiers", tiers)

# ---------- history extras (draft report card, keepers, legacy score, ...) ----------
import history_extra
HIST = json.load(open(os.path.join(HERE, "history_src.json"), encoding="utf-8"))
_h2h_reg = {"order": src["H2H_ORDER"],
            "grid": sleeper_merge.merge_h2h(src["H2H_ORDER"], src["H2H_REG"], SLEEPER) if SLEEPER else src["H2H_REG"]}
extra = history_extra.build(seasons, weekly, src, SLEEPER, HIST, managers, _h2h_reg, dict(ph2h), PRE2015_TITLES, CLICKY)

data = {
    "league": {"name": "West Milford Fantasy Football (WMFFB)", "founded": 2010, "platform": "NFL.com",
               "updated": "2026-12-14", "currentSeason": 2026,
               "format": "12 teams · 0.5 PPR · 2 keepers · 6-team playoffs (weeks 15–17)"},
    "managers": managers, "seasons": seasons, "early": early, "weekly": weekly,
    "topWeeks": week_scores[:15], "bottomWeeks": week_scores[-10:][::-1],
    "playoffGames": pg,
    "h2hReg": {"order": src["H2H_ORDER"], "through": SLEEPER["season"] if SLEEPER else 2025,
               "grid": sleeper_merge.merge_h2h(src["H2H_ORDER"], src["H2H_REG"], SLEEPER) if SLEEPER else src["H2H_REG"]},
    "sleeper": sleeper_merge.section(SLEEPER, src["KEEPERS_2026"]) if SLEEPER else None,
    "h2hPlayoff": dict(ph2h),
    "transactions": transactions,
    "extra": extra,
    "keepers2026": [{"mgr": a, "player": b, "pos": c, "round": d} for a, b, c, d in src["KEEPERS_2026"]],
    "notes": [
        "Seasons 2015–2025 come from the NFL.com league-history export; 2010–2014 records were not preserved, only members and title counts.",
        "Pre-2015 titles (Matt, Conor, Jason, Nick, Sean: one each) are inferred from the All-Time sheet; exact years are unknown.",
        "2022 title shared by Jason and Nick per league records (NFL.com lists Jason).",
        "Advanced weekly analytics (all-play, luck, consistency) use 2020–2026, the seasons with weekly scores in the Stats Corner sheets.",
    ],
}
os.makedirs(os.path.join(ROOT, "docs", "data"), exist_ok=True)
with open(os.path.join(ROOT, "docs", "data", "league.js"), "w", encoding="utf-8") as f:
    f.write("window.LEAGUE = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
print("managers", len(managers), "seasons", len(seasons), "weekly", list(weekly))
for m in sorted(managers, key=lambda x: -(x["titles"] + x["pre2015Titles"])):
    print(f'{m["key"]:8} titles {m["titles"]}+{m["pre2015Titles"]}  {m["w"]}-{m["l"]}-{m["t"]}  pw-pl {m["pw"]}-{m["pl"]}  finals {m["finals"]}')
for y, w in weekly.items():
    print(y, sorted(((t["luck"], m) for m, t in w["teams"].items()))[:2], sorted(((t["luck"], m) for m, t in w["teams"].items()))[-2:])

# Version the asset links so browsers pick up the new files right away.
import stamp_assets  # noqa: E402
stamp_assets.stamp()
