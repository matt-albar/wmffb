"""League-history analytics added in the 'all of them' pass.

build(...) returns a dict stored as LEAGUE.extra:
  r1         round-1 report card 2015-2026 (every first-round pick vs. ADP and outcome)
  drafts     every pick 2017-2025 (ClickyDraft boards) graded vs. ADP, career and per-season draft grades
  keepers    keeper value 2024-2026 (round paid vs. ADP-implied round, and what the player scored)
  slot       draft slot (first-round pick number) vs. finish, 2015-2025
  tendencies first-round position mix per manager, 2026 full-draft position-by-round
  titles     how each champion was built
  schedSwap  2026: every manager's record against every other manager's schedule
  close      close-game and blowout records (2026 regular season + every playoff game)
  weekly     weekly high/low leaderboards and single-week oddities 2020-2026
  rivalries  rivalry cards from the all-time head-to-head grids
  streaks    dynasty / drought tracker
  regression year-to-year carryover of wins, points and luck
  clutch     playoff scoring vs. own regular-season average
  waivers    2026 waiver/free-agent pickups: points they started for the team that added them
  trades     2026 trades: started points each side got afterwards
  legacy     composite legacy score (total and per season)
"""
import json, math, os, re, statistics as st
from collections import defaultdict

REPL = {"QB": 12, "RB": 30, "WR": 36, "TE": 12, "K": 12, "DEF": 12}
WINDOW = 3          # ADP neighbours on each side used to set a pick's expected value
SUFFIX = re.compile(r"\b(jr|sr|ii|iii|iv|v)\b")
ALIAS = {"rahchaad white": "rachaad white", "jaxson smith njigba": "jaxon smith njigba", "curits samuel": "curtis samuel",
         "tua tagavailoa": "tua tagovailoa", "pat friermuth": "pat freiermuth", "devin duverney": "devin duvernay",
         "josh palmer": "joshua palmer", "will fuller": "william fuller", "hollywood brown": "marquise brown",
         "nyheim hines": "nyheim miller hines", "steven hauschka": "stephen hauschka", "odell beckham": "odell beckham",
         "le veon bell": "leveon bell", "quentin judkins": "quinshon judkins"}
NICK = {"cardinals": "ARI", "falcons": "ATL", "ravens": "BAL", "bills": "BUF", "panthers": "CAR", "bears": "CHI",
        "bengals": "CIN", "browns": "CLE", "cowboys": "DAL", "broncos": "DEN", "lions": "DET", "packers": "GB",
        "texans": "HOU", "colts": "IND", "jaguars": "JAX", "chiefs": "KC", "chargers": "LAC", "rams": "LAR",
        "raiders": "LV", "dolphins": "MIA", "vikings": "MIN", "patriots": "NE", "saints": "NO", "giants": "NYG",
        "jets": "NYJ", "eagles": "PHI", "steelers": "PIT", "seahawks": "SEA", "49ers": "SF", "buccaneers": "TB",
        "titans": "TEN", "commanders": "WAS"}


def norm(n):
    n = n.lower().replace("’", "'")
    n = re.sub(r"[.'`]", "", n)
    n = SUFFIX.sub("", n)
    n = re.sub(r"[^a-z0-9 ]", " ", n)
    n = " ".join(n.split())
    return ALIAS.get(n, n)


def _r(xs, ys):
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    sx = sum((x - mx) ** 2 for x in xs) ** .5; sy = sum((y - my) ** 2 for y in ys) ** .5
    return sxy / (sx * sy) if sx and sy else 0.0


def _z(xs):
    m = sum(xs) / len(xs); sd = (sum((x - m) ** 2 for x in xs) / len(xs)) ** .5 or 1
    return [(x - m) / sd for x in xs]


def _grade(z):
    return "A" if z >= 1 else "B" if z >= .33 else "C" if z >= -.33 else "D" if z >= -1 else "F"


class Year:
    """Player values for one season: points over the positional replacement level, and ADP-implied expectations."""

    def __init__(self, pts, pos_of, adp_list):
        self.pts, self.pos_of = pts, pos_of
        by = defaultdict(list)
        for pid, p in pts.items():
            pos = pos_of(pid)
            if pos in REPL: by[pos].append(p)
        self.repl = {}
        for pos, n in REPL.items():
            xs = sorted(by[pos], reverse=True)
            self.repl[pos] = xs[n - 1] if len(xs) >= n else (xs[-1] if xs else 0)
        self.rank = {}
        for pos in REPL:
            order = sorted((pid for pid in pts if pos_of(pid) == pos), key=lambda q: -pts[q])
            for i, pid in enumerate(order): self.rank[pid] = i + 1
        self.adp = [a for a in adp_list if a.get("pid")]
        self.adp_vals = [self.value(a["pid"], a["pos"]) for a in self.adp]
        self.adp_idx = {a["pid"]: i for i, a in enumerate(self.adp)}

    def value(self, pid, pos):
        return round(self.pts.get(pid, 0) - self.repl.get(pos, 0), 1)

    def expected(self, i):
        lo, hi = max(0, i - WINDOW), min(len(self.adp_vals), i + WINDOW + 1)
        xs = [v for j, v in enumerate(self.adp_vals[lo:hi], lo) if j != i]
        return st.mean(xs) if xs else 0

    def grade_pick(self, pid, pos, pick):
        i = self.adp_idx.get(pid)
        adp = self.adp[i]["adp"] if i is not None else None
        exp = self.expected(i if i is not None else min(len(self.adp_vals) - 1, (pick or 6) - 1))
        val = self.value(pid, pos)
        return {"adp": adp, "pts": round(self.pts.get(pid, 0), 1), "value": val, "exp": round(exp, 1),
                "pov": round(val - exp, 1), "posRank": self.rank.get(pid)}


OLD_TEAM = {"STL": "LAR", "WSH": "WAS", "SD": "LAC", "JAC": "JAX"}


def _find(hist, name, pos):
    if pos == "DEF":
        for t in norm(name).split():
            if t.upper() in OLD_TEAM: return OLD_TEAM[t.upper()]
            if t in NICK: return NICK[t]
            if t.upper() in NICK.values(): return t.upper()
        return None
    c = hist["index"].get(f"{norm(name)}|{pos}") or []
    if not c:   # listed at another position (e.g. Ty Montgomery as WR, Jordan Matthews later a TE)
        c = next((v for k, v in hist["index"].items() if k.split("|")[0] == norm(name) and k.split("|")[1] not in ("K", "DEF")), [])
    return c[0] if c else None


def build(seasons, weekly, src, S, hist, managers, h2h_reg, h2h_po, pre2015_titles, clicky=None):
    out = {}
    names = hist["names"]
    # team defenses are keyed by team code; anything else tagged DEF is an individual defender, not a fantasy position here
    pos_of = lambda pid: "DEF" if pid.isalpha() else (None if names.get(pid, {}).get("pos") == "DEF" else names.get(pid, {}).get("pos"))
    years = {}
    for ys, pts in hist["stats"].items():
        y = int(ys)
        years[y] = Year({k: v[0] for k, v in pts.items()}, pos_of, hist["adp"][ys])
    if S:
        P = S["players"]
        s_pts = {pid: p["pts"] for pid, p in P.items()}
        s_adp = sorted(({"pid": p["pid"], "pos": P[p["pid"]]["pos"], "adp": p["adp"]} for p in S["draft"]["picks"] if p.get("adp")),
                       key=lambda a: a["adp"])
        years[2026] = Year(s_pts, lambda pid: P.get(pid, {}).get("pos"), s_adp)

    # ---------------- round-1 report card ----------------
    r1 = []
    for y, s in sorted(seasons.items()):
        Y = years[y]
        for p in s["draftR1"]:
            pid = _find(hist, p["player"], p["pos"])
            g = Y.grade_pick(pid, p["pos"], p["pick"]) if pid else {"adp": None, "pts": None, "value": None, "exp": None, "pov": None, "posRank": None}
            r1.append({"year": y, "pick": p["pick"], "mgr": p["mgr"], "player": p["player"], "pos": p["pos"], "nfl": p["nfl"], **g})
    if S:
        Y = years[2026]
        for p in sorted(S["draft"]["picks"], key=lambda p: p["pick"]):
            if p["round"] != 1: continue
            pl = S["players"][p["pid"]]
            r1.append({"year": 2026, "pick": p["pick"], "mgr": p["mgr"], "player": pl["n"], "pos": pl["pos"], "nfl": pl["tm"],
                       "inProgress": True, **Y.grade_pick(p["pid"], pl["pos"], p["pick"])})
    for p in r1:
        if p["posRank"] is None: p["hit"] = None; continue
        top, bust = (6, 15) if p["pos"] in ("QB", "TE") else (12, 30)
        p["hit"] = "hit" if p["posRank"] <= top else "bust" if p["posRank"] > bust else "ok"
        p["reach"] = round(p["pick"] - p["adp"], 1) if p["adp"] and p["pick"] else None
    povs = [p["pov"] for p in r1 if p["pov"] is not None and not p.get("inProgress")]
    mu, sd = st.mean(povs), st.pstdev(povs)
    for p in r1:
        if p["pov"] is not None: p["grade"] = _grade((p["pov"] - mu) / sd)
    car = defaultdict(list)
    for p in r1:
        if p["pov"] is not None and not p.get("inProgress"): car[p["mgr"]].append(p)
    career = []
    for m, ps in car.items():
        v = [p["pov"] for p in ps]
        career.append({"mgr": m, "n": len(ps), "pov": round(sum(v), 1), "avg": round(st.mean(v), 1),
                       "hits": sum(p["hit"] == "hit" for p in ps), "busts": sum(p["hit"] == "bust" for p in ps),
                       "best": max(ps, key=lambda p: p["pov"]), "worst": min(ps, key=lambda p: p["pov"]),
                       "avgPick": round(st.mean([p["pick"] for p in ps if p["pick"]] or [0]), 1)})
    # shrink small samples toward the league mean (5 phantom average picks) before grading
    for c in career:
        c["adj"] = round((c["avg"] * c["n"]) / (c["n"] + 5), 1)
    za = _z([c["adj"] for c in career])
    for c, z in zip(career, za):
        c["z"] = round(z, 2); c["grade"] = _grade(z)
    career.sort(key=lambda c: -c["adj"])
    out["r1"] = {"picks": r1, "career": career, "repl": REPL, "window": WINDOW, "sd": round(sd, 1)}

    # ---------------- keepers 2024-2026 ----------------
    K = src.get("KEEPERS_HIST", {})
    kept = []
    for y, rows in sorted(K.items()):
        Y = years.get(y)
        if not Y: continue
        for m, n, pos, rnd in rows:
            pid = None
            if y == 2026 and S:
                nn = norm(n)
                pid = next((p["pid"] for p in S["draft"]["picks"] if p["mgr"] == m and
                            (norm(S["players"][p["pid"]]["n"]) == nn or
                             (norm(S["players"][p["pid"]]["n"]).split()[-1] == nn.split()[-1] and norm(S["players"][p["pid"]]["n"])[0] == nn[0]))), None)
            else:
                pid = _find(hist, n, pos)
            if not pid: continue
            g = Y.grade_pick(pid, pos, (rnd - 1) * 12 + 6)
            adp = g["adp"] if g else None
            adp_rnd = math.ceil(adp / 12) if adp else None
            kept.append({"year": y, "mgr": m, "player": n, "pos": pos, "round": rnd, "adp": adp,
                         "adpRound": adp_rnd, "surplus": (rnd - adp_rnd) if adp_rnd else None,
                         "pts": g["pts"] if g else None, "posRank": g["posRank"] if g else None,
                         "value": g["value"] if g else None, "inProgress": y == 2026})
    # expected value for the round paid: average value of ADP neighbours at that slot
    for k in kept:
        Y = years[k["year"]]
        k["roundExp"] = round(Y.expected(min(len(Y.adp_vals) - 1, (k["round"] - 1) * 12 + 5)), 1)
        k["pov"] = round(k["value"] - k["roundExp"], 1) if k["value"] is not None else None
    km = defaultdict(list)
    for k in kept: km[k["mgr"]].append(k)
    kmgr = [{"mgr": m, "n": len(v), "pov": round(sum(k["pov"] or 0 for k in v), 1),
             "surplus": round(st.mean([k["surplus"] for k in v if k["surplus"] is not None] or [0]), 1),
             "best": max(v, key=lambda k: k["pov"] or -999)} for m, v in km.items()]
    kmgr.sort(key=lambda r: -r["pov"])
    out["keepers"] = {"list": kept, "byMgr": kmgr}

    # ---------------- every pick, 2017-2025 (ClickyDraft) ----------------
    if clicky:
        def starter(pos, rk):
            top = 6 if pos in ("QB", "TE") else 12 if pos in ("RB", "WR") else 6
            return rk is not None and rk <= top
        drafts, flat = {}, []
        unmatched = []
        for y, d in sorted(clicky.items()):
            Y = years.get(y)
            rows = []
            for rnd, pick, sl, keep, name, pos, nfl, mgr in d["picks"]:
                pid = _find(hist, name, pos) if Y else None
                if pid and pos == "DEF" and pid not in Y.pts: pid = None
                if not pid: unmatched.append(f"{y} {name}")
                g = Y.grade_pick(pid, pos, pick) if pid else {"adp": None, "pts": None, "posRank": None, "pov": None, "value": None, "exp": None}
                r = {"year": y, "round": rnd, "pick": pick, "slot": sl, "keeper": bool(keep), "player": name, "pos": pos,
                     "nfl": nfl, "mgr": mgr, "adp": g["adp"], "pts": g["pts"], "posRank": g["posRank"], "pov": g["pov"]}
                r["starter"] = starter(pos, g["posRank"])
                rows.append(r); flat.append(r)
            drafts[y] = {"size": d["size"], "slots": {str(k): v for k, v in d["slots"].items()},
                         "picks": [[r["round"], r["pick"], r["slot"], int(r["keeper"]), r["player"], r["pos"], r["nfl"], r["mgr"],
                                    r["adp"], r["pts"], r["posRank"], r["pov"]] for r in rows]}
        graded = [r for r in flat if r["pov"] is not None and not r["keeper"]]

        # per manager-season: total points over ADP from non-keeper picks, curved within the season
        ms = defaultdict(list)
        for r in graded: ms[(r["year"], r["mgr"])].append(r)
        seasons_rows = []
        for y in sorted({k[0] for k in ms}):
            keys = [k for k in ms if k[0] == y]
            tot = {k: sum(r["pov"] for r in ms[k]) for k in keys}
            zs = dict(zip(keys, _z([tot[k] for k in keys])))
            tm = {t["mgr"]: t for t in seasons[y]["teams"]} if y in seasons else {}
            order = sorted(keys, key=lambda k: -tot[k])
            for i, k in enumerate(order):
                t = tm.get(k[1]); g = t and t["w"] + t["l"] + t["t"]
                seasons_rows.append({"year": y, "mgr": k[1], "pov": round(tot[k], 1), "z": round(zs[k], 2), "grade": _grade(zs[k]),
                                     "rank": i + 1, "n": len(ms[k]), "starters": sum(r["starter"] for r in ms[k]),
                                     "wp": round((t["w"] + .5 * t["t"]) / g, 3) if t else None,
                                     "final": t["final"] if t else None, "champ": bool(t and t["final"] == 1)})
        both = [r for r in seasons_rows if r["wp"] is not None]
        r_wp = _r([r["z"] for r in both], [r["wp"] for r in both]) if both else 0
        top = [r for r in both if r["rank"] == 1]

        # career, by draft phase
        phase = lambda rnd: "early" if rnd <= 3 else "mid" if rnd <= 8 else "late"
        cm = defaultdict(list)
        for r in graded: cm[r["mgr"]].append(r)
        career = []
        for m, ps in cm.items():
            v = [p["pov"] for p in ps]
            ph = {k: [p["pov"] for p in ps if phase(p["round"]) == k] for k in ("early", "mid", "late")}
            sr = [r for r in seasons_rows if r["mgr"] == m]
            late = [p for p in ps if p["round"] >= 6]
            career.append({"mgr": m, "n": len(ps), "drafts": len(sr), "pov": round(sum(v), 1),
                           "perDraft": round(sum(v) / len(sr), 1), "avg": round(st.mean(v), 2),
                           "phase": {k: round(st.mean(x), 1) if x else None for k, x in ph.items()},
                           "lateHits": sum(p["starter"] for p in late), "late": len(late),
                           "best": max(ps, key=lambda p: p["pov"]), "worst": min(ps, key=lambda p: p["pov"]),
                           "grades": {r["year"]: r["grade"] for r in sr}, "wins": sum(r["rank"] == 1 for r in sr)})
        # shrink toward average as if each manager had 2 extra average drafts, then curve
        for c in career:
            c["adj"] = round(c["perDraft"] * c["drafts"] / (c["drafts"] + 2), 1)
        for c, z in zip(career, _z([c["adj"] for c in career])):
            c["z"] = round(z, 2); c["grade"] = _grade(z)
        career.sort(key=lambda c: -c["adj"])

        steals = sorted((r for r in graded if r["round"] >= 4), key=lambda r: -r["pov"])[:15]
        busts = sorted((r for r in graded if r["round"] <= 4), key=lambda r: r["pov"])[:15]
        out["drafts"] = {"years": drafts, "career": career, "seasons": seasons_rows,
                         "steals": steals, "busts": busts, "rWp": round(r_wp, 3), "nSeasons": len(both),
                         "topDrafter": {"n": len(top), "playoffs": sum(1 for r in top if seasons[r["year"]]["teams"] and
                                                                   next(t for t in seasons[r["year"]]["teams"] if t["mgr"] == r["mgr"])["rank"] <= 6),
                                        "titles": sum(r["champ"] for r in top)},
                         "champRanks": [{"year": r["year"], "mgr": r["mgr"], "rank": r["rank"], "grade": r["grade"]} for r in both if r["champ"]],
                         "unmatched": unmatched}

        # position habits across every full draft (ClickyDraft 2017-2025 + Sleeper 2026)
        hab = defaultdict(lambda: defaultdict(list))   # mgr -> stat -> values
        all_drafts = [(y, [(r["round"], r["pos"], r["mgr"], r["keeper"]) for r in flat if r["year"] == y]) for y in drafts]
        if S:
            all_drafts.append((2026, [(p["round"], S["players"][p["pid"]]["pos"], p["mgr"], p.get("keeper", False)) for p in S["draft"]["picks"]]))
        for y, picks in all_drafts:
            by_m = defaultdict(list)
            for rnd, pos, m, keep in picks: by_m[m].append((rnd, pos))
            for m, ps in by_m.items():
                for pos in ("QB", "TE", "K", "DEF"):
                    rs = [rnd for rnd, p in ps if p == pos]
                    if rs: hab[m]["first" + pos].append(min(rs))
                early = [p for rnd, p in ps if rnd <= 5]
                hab[m]["rbEarly"].append(sum(p == "RB" for p in early))
                hab[m]["wrEarly"].append(sum(p == "WR" for p in early))
                hab[m]["qbs"].append(sum(p == "QB" for rnd, p in ps))
                for pos in ("QB", "RB", "WR", "TE", "K", "DEF"):
                    hab[m]["n" + pos].append(sum(p == pos for rnd, p in ps))
        habits = {m: {k: round(st.mean(v), 1) for k, v in d.items()} | {"drafts": len(d["rbEarly"])} for m, d in hab.items()}
        lg = defaultdict(list)
        for d in hab.values():
            for k, v in d.items(): lg[k] += v
        out["habits"] = {"byMgr": habits, "league": {k: round(st.mean(v), 1) for k, v in lg.items()},
                         "years": [y for y, _ in all_drafts]}

    # ---------------- draft slot vs finish ----------------
    slot = []
    for y, s in sorted(seasons.items()):
        tm = {t["mgr"]: t for t in s["teams"]}
        for p in s["draftR1"]:
            t = tm.get(p["mgr"])
            if not t or not p["pick"]: continue
            g = t["w"] + t["l"] + t["t"]
            slot.append({"year": y, "mgr": p["mgr"], "slot": p["pick"], "size": s["size"], "final": t["final"],
                         "rank": t["rank"], "wp": round((t["w"] + .5 * t["t"]) / g, 3), "champ": t["final"] == 1,
                         "slotPct": round((p["pick"] - 1) / (s["size"] - 1), 3), "finalPct": round((t["final"] - 1) / (s["size"] - 1), 3)})
    by_slot = defaultdict(list)
    for r in slot: by_slot[r["slot"]].append(r)
    out["slot"] = {"rows": slot,
                   "bySlot": [{"slot": k, "n": len(v), "avgFinish": round(st.mean(r["final"] for r in v), 2),
                               "wp": round(st.mean(r["wp"] for r in v), 3), "titles": sum(r["champ"] for r in v),
                               "playoffs": sum(r["rank"] <= 6 for r in v)} for k, v in sorted(by_slot.items())],
                   "r": round(_r([r["slotPct"] for r in slot], [r["finalPct"] for r in slot]), 3),
                   "rWp": round(_r([r["slotPct"] for r in slot], [r["wp"] for r in slot]), 3), "n": len(slot)}

    # ---------------- tendencies ----------------
    pos_mix = defaultdict(lambda: defaultdict(int))
    for p in r1: pos_mix[p["mgr"]][p["pos"]] += 1
    league_r1 = defaultdict(lambda: defaultdict(int))
    for p in r1: league_r1[p["year"]][p["pos"]] += 1
    full = defaultdict(lambda: defaultdict(list))
    if S:
        for p in S["draft"]["picks"]:
            full[p["mgr"]][S["players"][p["pid"]]["pos"]].append(p["round"])
    first_round_by_pos = {m: {pos: min(v) for pos, v in d.items()} for m, d in full.items()}
    out["tendencies"] = {"r1Mix": {m: dict(d) for m, d in pos_mix.items()},
                         "leagueR1": {y: dict(d) for y, d in sorted(league_r1.items())},
                         "full2026": {m: {pos: sorted(v) for pos, v in d.items()} for m, d in full.items()},
                         "firstPos2026": first_round_by_pos,
                         "trend": src.get("DRAFT_TRENDS")}

    # ---------------- how titles were won ----------------
    titles = []
    for y, s in sorted(seasons.items()):
        teams = s["teams"]
        pf_rank = {t["mgr"]: i + 1 for i, t in enumerate(sorted(teams, key=lambda t: -t["pf"]))}
        mv_rank = {t["mgr"]: i + 1 for i, t in enumerate(sorted(teams, key=lambda t: -t["moves"]))}
        champs = s["sharedTitle"] or [s["champion"]]
        for c in champs:
            t = next(t for t in teams if t["mgr"] == c)
            p1 = next((p for p in r1 if p["year"] == y and p["mgr"] == c), None)
            wk = weekly.get(y, {}).get("teams", {}).get(c) if weekly.get(y) else None
            titles.append({"year": y, "mgr": c, "shared": bool(s["sharedTitle"]), "seed": t["rank"], "size": s["size"],
                           "w": t["w"], "l": t["l"], "pfRank": pf_rank[c], "movesRank": mv_rank[c], "trades": t["trades"],
                           "r1": p1 and {"player": p1["player"], "pos": p1["pos"], "pov": p1["pov"], "grade": p1.get("grade")},
                           "luck": wk and wk["luck"], "allPlay": wk and wk["allPlayPct"]})
    n = len(titles)
    out["titles"] = {"list": titles, "summary": {
        "n": n, "top3pf": sum(t["pfRank"] <= 3 for t in titles), "top2seed": sum(t["seed"] <= 2 for t in titles),
        "seed3to6": sum(t["seed"] > 2 for t in titles), "pf1": sum(t["pfRank"] == 1 for t in titles),
        "avgSeed": round(st.mean(t["seed"] for t in titles), 2), "avgPfRank": round(st.mean(t["pfRank"] for t in titles), 2),
        "avgMovesRank": round(st.mean(t["movesRank"] for t in titles), 2),
        "r1Good": sum(1 for t in titles if t["r1"] and t["r1"]["pov"] is not None and t["r1"]["pov"] > 0),
        "r1Known": sum(1 for t in titles if t["r1"] and t["r1"]["pov"] is not None),
        "luckPos": sum(1 for t in titles if t["luck"] is not None and t["luck"] > 0),
        "luckKnown": sum(1 for t in titles if t["luck"] is not None)}}

    # ---------------- schedule swap (2026) ----------------
    if S:
        reg = [g for g in S["games"] if g["final"] and g["week"] < S["playoffWeekStart"]]
        score = defaultdict(dict); opp = defaultdict(dict)
        for g in reg:
            score[g["a"]][g["week"]] = g["ap"]; score[g["b"]][g["week"]] = g["bp"]
            opp[g["a"]][g["week"]] = g["b"]; opp[g["b"]][g["week"]] = g["a"]
        ms = sorted(score)
        grid = {}
        for a in ms:
            for b in ms:
                w = l = t = 0
                for wk, o in opp[b].items():
                    o2 = b if o == a else o
                    if o2 == a: continue
                    x, y_ = score[a][wk], score[o2][wk]
                    if x > y_: w += 1
                    elif x < y_: l += 1
                    else: t += 1
                grid[f"{a}|{b}"] = [w, l, t]
        out["schedSwap"] = {"order": ms, "grid": grid, "weeks": max(g["week"] for g in reg)}

    # ---------------- close games / blowouts ----------------
    close = defaultdict(lambda: {"cw": 0, "cl": 0, "bw": 0, "bl": 0, "n": 0})
    games = []
    if S:
        for g in S["games"]:
            if g["final"]: games.append({"year": 2026, "week": g["week"], "a": g["a"], "ap": g["ap"], "b": g["b"], "bp": g["bp"], "po": False})
    for y, s in seasons.items():
        for g in s["games"]:
            if g["kind"] == "champ":
                games.append({"year": y, "week": g["week"], "a": g["a"], "ap": g["ap"], "b": g["b"], "bp": g["bp"], "po": True, "round": g["round"]})
    for g in games:
        m = abs(g["ap"] - g["bp"])
        if g["ap"] == g["bp"]: continue
        wn, ls = (g["a"], g["b"]) if g["ap"] > g["bp"] else (g["b"], g["a"])
        close[wn]["n"] += 1; close[ls]["n"] += 1
        if m < 10: close[wn]["cw"] += 1; close[ls]["cl"] += 1
        if m >= 40: close[wn]["bw"] += 1; close[ls]["bl"] += 1
    nail = sorted(games, key=lambda g: abs(g["ap"] - g["bp"]))[:10]
    out["close"] = {"byMgr": {m: v for m, v in close.items()}, "closest": nail, "threshold": 10, "blowout": 40}

    # ---------------- weekly leaderboards 2020-2026 ----------------
    hi = defaultdict(int); lo = defaultdict(int); above = defaultdict(int); wks = defaultdict(int)
    hi_loss, lo_win = [], []
    for y, w in weekly.items():
        n = w["regWeeksPlayed"]; sc = w["scores"]; rs = w["results"]
        for k in range(n):
            vals = {m: sc[m][k] for m in sc}
            mx, mn = max(vals.values()), min(vals.values())
            med = st.median(vals.values())
            for m, v in vals.items():
                wks[m] += 1
                if v == mx: hi[m] += 1
                if v == mn: lo[m] += 1
                if v > med: above[m] += 1
                if rs[m][k] == 0: hi_loss.append({"year": y, "week": k + 1, "mgr": m, "pts": v})
                if rs[m][k] == 1: lo_win.append({"year": y, "week": k + 1, "mgr": m, "pts": v})
    hi_loss.sort(key=lambda r: -r["pts"]); lo_win.sort(key=lambda r: r["pts"])
    out["weekly"] = {"byMgr": {m: {"weeks": wks[m], "high": hi[m], "low": lo[m], "above": above[m]} for m in wks},
                     "highLoss": hi_loss[:10], "lowWin": lo_win[:10], "years": sorted(weekly)}

    # ---------------- rivalries ----------------
    order, grid = h2h_reg["order"], h2h_reg["grid"]
    pairs = []
    for i, a in enumerate(order):
        for j, b in enumerate(order):
            if j <= i: continue
            cell = grid[i][j] if i < len(grid) and j < len(grid[i]) else None
            if not cell or cell in ("—", "-"): continue
            try: w, l = (int(x) for x in cell.split("-")[:2])
            except ValueError: continue
            if w + l == 0: continue
            pw, pl = (h2h_po.get(f"{a}|{b}") or [0, 0])
            pairs.append({"a": a, "b": b, "w": w, "l": l, "n": w + l, "pw": pw, "pl": pl,
                          "share": round(w / (w + l), 3)})
    big = [p for p in pairs if p["n"] >= 8]
    out["rivalries"] = {
        "pairs": pairs,
        "mostPlayed": sorted(pairs, key=lambda p: (-p["n"], abs(p["share"] - .5)))[:6],
        "lopsided": sorted(big, key=lambda p: -abs(p["share"] - .5))[:6],
        "even": sorted(big, key=lambda p: (abs(p["share"] - .5), -p["n"]))[:6],
        "playoff": sorted([p for p in pairs if p["pw"] + p["pl"] >= 2], key=lambda p: -(p["pw"] + p["pl"]))[:6]}

    # ---------------- dynasty / drought ----------------
    last_year = max(seasons)
    mrows = []
    for M in managers:
        m = M["key"]
        rows = [(y, next((t for t in s["teams"] if t["mgr"] == m), None)) for y, s in sorted(seasons.items())]
        rows = [(y, t) for y, t in rows if t]
        if not rows: continue
        titles_y = [y for y, s in seasons.items() if m in (s["sharedTitle"] or [s["champion"]])]
        po = [y for y, t in rows if t["rank"] <= 6]
        fin = [y for y, t in rows if t["final"] <= 2]

        def streak(flags):
            best = cur = 0
            for f in flags:
                cur = cur + 1 if f else 0; best = max(best, cur)
            return best
        flags_po = [t["rank"] <= 6 for _, t in rows]
        cur_po = 0
        for f in reversed(flags_po):
            if not f: break
            cur_po += 1
        cur_dry = 0
        for f in reversed(flags_po):
            if f: break
            cur_dry += 1
        mrows.append({"mgr": m, "seasons": len(rows), "titles": sorted(titles_y), "lastTitle": max(titles_y) if titles_y else None,
                      "lastFinal": max(fin) if fin else None, "lastPlayoff": max(po) if po else None,
                      "poStreakBest": streak(flags_po), "poStreakNow": cur_po, "poDroughtNow": cur_dry,
                      "poDroughtBest": streak([not f for f in flags_po]),
                      "titleDrought": (last_year - max(titles_y)) if titles_y else None,
                      "active": M["active"], "pre2015Titles": pre2015_titles.get(m, 0)})
    out["streaks"] = {"rows": mrows, "through": last_year}

    # ---------------- regression to the mean ----------------
    byk = {}
    for y, s in seasons.items():
        pfz = dict(zip([t["mgr"] for t in s["teams"]], _z([t["pf"] for t in s["teams"]])))
        for t in s["teams"]:
            g = t["w"] + t["l"] + t["t"]
            # Pythagorean expectation (exponent 2.37 is standard for points-based leagues; fit below)
            byk[(t["mgr"], y)] = {"wp": (t["w"] + .5 * t["t"]) / g, "pfz": pfz[t["mgr"]], "pf": t["pf"], "pa": t["pa"]}
    best_k, best_err = 2.0, 9e9
    for k10 in range(10, 160, 2):
        k = k10 / 10
        err = sum((v["wp"] - v["pf"] ** k / (v["pf"] ** k + v["pa"] ** k)) ** 2 for v in byk.values())
        if err < best_err: best_k, best_err = k, err
    pairs_ = []
    for (m, y), v in byk.items():
        nx = byk.get((m, y + 1))
        if not nx: continue
        py = v["pf"] ** best_k / (v["pf"] ** best_k + v["pa"] ** best_k)
        pairs_.append({"mgr": m, "y": y, "wp": round(v["wp"], 3), "wpNext": round(nx["wp"], 3),
                       "pfz": round(v["pfz"], 2), "pfzNext": round(nx["pfz"], 2),
                       "luck": round(v["wp"] - py, 3), "dWp": round(nx["wp"] - v["wp"], 3)})
    n = len(pairs_)
    out["regression"] = {"pairs": pairs_, "n": n, "k": best_k,
                         "rWp": round(_r([p["wp"] for p in pairs_], [p["wpNext"] for p in pairs_]), 3),
                         "rPf": round(_r([p["pfz"] for p in pairs_], [p["pfzNext"] for p in pairs_]), 3),
                         "rLuck": round(_r([p["luck"] for p in pairs_], [p["dWp"] for p in pairs_]), 3),
                         "luckyNext": round(st.mean([p["dWp"] for p in pairs_ if p["luck"] >= .1] or [0]), 3),
                         "unluckyNext": round(st.mean([p["dWp"] for p in pairs_ if p["luck"] <= -.1] or [0]), 3),
                         "nLucky": sum(p["luck"] >= .1 for p in pairs_), "nUnlucky": sum(p["luck"] <= -.1 for p in pairs_)}

    # ---------------- playoff clutch ----------------
    cl = defaultdict(list)
    for y, s in seasons.items():
        ppg = {t["mgr"]: t["pf"] / (t["w"] + t["l"] + t["t"]) for t in s["teams"]}
        lg = st.mean(ppg.values())
        for g in s["games"]:
            if g["kind"] != "champ": continue
            for me, mp, op in ((g["a"], g["ap"], g["bp"]), (g["b"], g["bp"], g["ap"])):
                cl[me].append({"year": y, "round": g["round"], "pts": mp, "ppg": round(ppg[me], 2), "lg": lg,
                               "diff": round(mp - ppg[me], 2), "ratio": mp / ppg[me], "win": mp > op})
    clutch = []
    for m, v in cl.items():
        clutch.append({"mgr": m, "n": len(v), "w": sum(x["win"] for x in v), "l": sum(not x["win"] for x in v),
                       "avgDiff": round(st.mean(x["diff"] for x in v), 1),
                       "index": round((st.mean(x["ratio"] for x in v) - 1) * 100, 1),
                       "best": max(v, key=lambda x: x["diff"]), "worst": min(v, key=lambda x: x["diff"])})
    clutch.sort(key=lambda r: -r["index"])
    out["clutch"] = clutch

    # ---------------- 2026 waivers and trades ----------------
    if S and S.get("adds") is not None:
        started = defaultdict(lambda: defaultdict(float))  # (mgr) -> pid -> pts started from week
        by_week = defaultdict(dict)
        for L in S["lineups"]:
            for pid, pt in zip(L["starters"], L["startersPoints"]):
                by_week[(L["mgr"], pid)][L["week"]] = pt or 0

        def pts_after(m, pid, wk, until=None):
            return round(sum(v for w, v in by_week.get((m, pid), {}).items() if w >= wk and (until is None or w < until)), 1)
        # an add stays credited until the same manager adds that player again (avoid double counting)
        seen = {}
        adds = []
        for a in sorted(S["adds"], key=lambda a: a["week"]):
            key = (a["mgr"], a["pid"])
            if key in seen: continue
            seen[key] = a["week"]
            pl = S["players"].get(a["pid"], {})
            adds.append({"week": a["week"], "mgr": a["mgr"], "pid": a["pid"], "player": pl.get("n", a["pid"]),
                         "pos": pl.get("pos"), "type": a["type"], "started": pts_after(a["mgr"], a["pid"], a["week"]),
                         "starts": sum(1 for w in by_week.get(key, {}) if w >= a["week"])})
        adds.sort(key=lambda a: -a["started"])
        wm = defaultdict(lambda: {"adds": 0, "pts": 0.0, "hits": 0})
        for a in adds:
            r = wm[a["mgr"]]; r["adds"] += 1; r["pts"] += a["started"]; r["hits"] += a["started"] >= 50
        out["waivers"] = {"top": adds[:15], "byMgr": {m: {**v, "pts": round(v["pts"], 1)} for m, v in wm.items()},
                          "through": S["lastFinalWeek"], "hit": 50}
        tr = []
        for t in S["trades"]:
            sides = []
            for m, sd in t["sides"].items():
                got = [{"player": S["players"].get(p, {}).get("n", p), "pos": S["players"].get(p, {}).get("pos"),
                        "pts": pts_after(m, p, t["week"])} for p in sd["got"]]
                sides.append({"mgr": m, "got": got, "pts": round(sum(g["pts"] for g in got), 1)})
            tr.append({"week": t["week"], "sides": sides, "picks": t["picks"]})
        out["trades"] = tr

    # ---------------- legacy score ----------------
    out["allPlay"] = allplay(seasons, weekly, S)
    out["research"] = research(seasons, flat if clicky else [], S, hist)
    out["legacy"] = legacy(seasons, S, managers, pre2015_titles, {(r["year"], r["mgr"]): r["expW"] for r in out["allPlay"]["rows"]})
    return out


W_LEG = {"title": 40, "final": 20, "playoff": 10, "seed1": 5, "win": 1, "allPlay": 0.5, "pf": 5, "last": -5, "pre2015Title": 40}


def allplay(seasons, weekly, S):
    """All-play: each week, a team's record if it had played every other team. It strips out schedule luck.
    Measured from weekly scores 2020 onward. 2015-2019 have no weekly scores, so all-play % is estimated
    from season points (z-score within the season), using the fit from the measured seasons."""
    meas, xs, ys = {}, [], []
    for y, w in weekly.items():
        for m, tm in w["teams"].items():
            meas[(y, m)] = tm
    for y, s in seasons.items():
        if y not in weekly: continue
        pfs = [t["pf"] for t in s["teams"]]; mu, sd = st.mean(pfs), st.pstdev(pfs)
        for t in s["teams"]:
            tm = meas.get((y, t["mgr"]))
            if tm: xs.append((t["pf"] - mu) / sd); ys.append(tm["allPlayPct"])
    mx, my = st.mean(xs), st.mean(ys)
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sum((x - mx) ** 2 for x in xs); a = my - b * mx
    resid = st.pstdev([y - (a + b * x) for x, y in zip(xs, ys)])
    rows = []
    for y, s in sorted(seasons.items()):
        pfs = [t["pf"] for t in s["teams"]]; mu, sd = st.mean(pfs), st.pstdev(pfs)
        for t in s["teams"]:
            g = t["w"] + t["l"] + t["t"]; tm = meas.get((y, t["mgr"]))
            if tm:
                pct, apw, apl, est = tm["allPlayPct"], tm["allPlayW"], tm["allPlayL"], False
            else:
                pct, est = min(.95, max(.05, a + b * (t["pf"] - mu) / sd)), True
                apw = apl = None
            rows.append({"year": y, "mgr": t["mgr"], "pct": round(pct, 4), "apW": apw, "apL": apl, "est": est,
                         "w": t["w"] + .5 * t["t"], "g": g, "expW": round(pct * g, 2), "luck": round(t["w"] + .5 * t["t"] - pct * g, 2),
                         "rank": t["rank"]})
    if S and 2026 in weekly:
        for m, tm in weekly[2026]["teams"].items():
            g = tm["w"] + tm["l"]
            rows.append({"year": 2026, "mgr": m, "pct": tm["allPlayPct"], "apW": tm["allPlayW"], "apL": tm["allPlayL"], "est": False,
                         "w": tm["w"], "g": g, "expW": round(tm["allPlayPct"] * g, 2), "luck": round(tm["w"] - tm["allPlayPct"] * g, 2),
                         "rank": None, "inProgress": True})
    # season all-play rank
    for y in {r["year"] for r in rows}:
        yr = sorted((r for r in rows if r["year"] == y), key=lambda r: -r["pct"])
        for i, r in enumerate(yr): r["apRank"] = i + 1
    car = defaultdict(list)
    for r in rows: car[r["mgr"]].append(r)
    career = []
    for m, rs in car.items():
        ms = [r for r in rs if not r["est"]]
        W_, G = sum(r["w"] for r in rs), sum(r["g"] for r in rs)
        e = sum(r["expW"] for r in rs)
        career.append({"mgr": m, "n": len(rs), "nMeas": len(ms),
                       "apW": sum(r["apW"] for r in ms), "apL": sum(r["apL"] for r in ms),
                       "apPct": round(sum(r["apW"] for r in ms) / (sum(r["apW"] + r["apL"] for r in ms) or 1), 4) if ms else None,
                       "measWp": round(sum(r["w"] for r in ms) / (sum(r["g"] for r in ms) or 1), 4) if ms else None,
                       "expW": round(e, 1), "w": W_, "g": G, "wp": round(W_ / G, 4), "expPct": round(e / G, 4),
                       "luck": round(W_ - e, 1), "apFirst": sum(r["apRank"] == 1 and not r.get("inProgress") for r in rs)})
    career.sort(key=lambda c: -c["expPct"])
    return {"rows": rows, "career": career, "fit": {"a": round(a, 4), "b": round(b, 4), "r": round(_r(xs, ys), 3),
                                                     "residSd": round(resid, 4), "n": len(xs)},
            "measuredFrom": min(weekly)}


def legacy(seasons, S, managers, pre2015, ap=None):
    """Everything adds up; nothing is graded on a curve except points, which are scaled to each season's average.
    Per season: title 40 (a shared title is 20 each), title-game appearance 20 (champion and runner-up),
    playoff berth 10, #1 seed 5, 1 per regular-season win (ties 0.5), 0.5 per all-play expected win (schedule-neutral),
    5 x (points for / league average points for),
    last place -5. Pre-2015 titles (years not recorded) add 40 each to the total but not to the per-season average.
    2026 counts wins and points so far; its playoff credit is added once the season is decided."""
    rows = defaultdict(lambda: {"seasons": [], "total": 0.0, "parts": defaultdict(float)})

    def add(m, y, parts, **kw):
        sc = sum(parts.values())
        R = rows[m]
        R["seasons"].append({"year": y, "score": round(sc, 1), **kw, **{k: round(v, 1) for k, v in parts.items()}})
        R["total"] += sc
        for k, v in parts.items(): R["parts"][k] += v
    for y, s in sorted(seasons.items()):
        teams = s["teams"]
        avg_pf = st.mean(t["pf"] for t in teams)
        champs = s["sharedTitle"] or [s["champion"]]
        for t in teams:
            m = t["mgr"]
            add(m, y, {
                "title": (W_LEG["title"] / len(champs)) if m in champs else 0,
                "final": W_LEG["final"] if t["final"] <= 2 else 0,
                "playoff": W_LEG["playoff"] if t["rank"] <= s["playoffTeams"] else 0,
                "seed1": W_LEG["seed1"] if t["rank"] == 1 else 0,
                "wins": W_LEG["win"] * (t["w"] + .5 * t["t"]),
                "allPlay": W_LEG["allPlay"] * ap.get((y, m), 0),
                "pf": W_LEG["pf"] * t["pf"] / avg_pf,
                "last": W_LEG["last"] if t["final"] == s["size"] else 0})
    if S:
        avg_pf = st.mean(t["pf"] for t in S["standings"])
        for t in S["standings"]:
            add(t["mgr"], 2026, {"title": 0, "final": 0, "playoff": 0, "seed1": 0, "wins": W_LEG["win"] * t["w"],
                                 "allPlay": W_LEG["allPlay"] * ap.get((2026, t["mgr"]), 0),
                                 "pf": W_LEG["pf"] * t["pf"] / avg_pf, "last": 0}, inProgress=True)
    out = []
    for m, R in rows.items():
        pre = pre2015.get(m, 0) * W_LEG["pre2015Title"]
        n = len(R["seasons"])
        out.append({"mgr": m, "n": n, "total": round(R["total"] + pre, 1), "pre2015": pre,
                    "avg": round(R["total"] / n, 1) if n else None,
                    "parts": {k: round(v, 1) for k, v in R["parts"].items()}, "seasons": R["seasons"]})
    out.sort(key=lambda r: -r["total"])
    for i, r in enumerate(sorted(out, key=lambda r: -(r["avg"] or -99))): r["avgRank"] = i + 1
    for i, r in enumerate(out): r["totalRank"] = i + 1
    return {"rows": out, "weights": W_LEG}


# ---------------- research ideas from the Drive "Research" folder ----------------
def _welch(a, b):
    """Welch's t, a two-sided p-value (normal approximation, fine at these sample sizes) and Cohen's d."""
    ma, mb, va, vb = st.mean(a), st.mean(b), st.variance(a), st.variance(b)
    t = (ma - mb) / math.sqrt(va / len(a) + vb / len(b))
    p = math.erfc(abs(t) / math.sqrt(2))
    sp = math.sqrt(((len(a) - 1) * va + (len(b) - 1) * vb) / (len(a) + len(b) - 2))
    return round(t, 2), round(p, 4), round((ma - mb) / sp, 2)


def research(seasons, drafts_flat, S, hist):
    out = {}

    # 1. D/ST and kickers: does taking one early pay off?
    names = hist["names"]
    rank = {}
    for ys, pts in hist["stats"].items():
        y = int(ys)
        for pos in ("DEF", "K"):
            ids = [pid for pid in pts if (pid.isalpha() if pos == "DEF" else names.get(pid, {}).get("pos") == "K")]
            for i, pid in enumerate(sorted(ids, key=lambda q: -pts[q][0])): rank[(y, pid)] = i + 1
    st_rows = {"DEF": [], "K": []}
    skipped = defaultdict(lambda: {"DEF": 0, "K": 0, "drafts": 0})
    for y in sorted({r["year"] for r in drafts_flat}):
        yr = [r for r in drafts_flat if r["year"] == y]
        for m in {r["mgr"] for r in yr}:
            skipped[m]["drafts"] += 1
            for pos in ("DEF", "K"):
                if not any(r["mgr"] == m and r["pos"] == pos for r in yr): skipped[m][pos] += 1
        for pos in ("DEF", "K"):
            ps = sorted((r for r in yr if r["pos"] == pos), key=lambda r: r["pick"])
            for i, r in enumerate(ps):
                st_rows[pos].append({"year": y, "mgr": r["mgr"], "player": r["player"], "round": r["round"], "pick": r["pick"],
                                     "order": i + 1, "finish": r["posRank"], "pts": r["pts"]})
    dst = {}
    for pos, rows in st_rows.items():
        rows = [r for r in rows if r["finish"]]
        by = defaultdict(list)
        for r in rows: by[min(r["order"], 10)].append(r)
        order = [{"order": k, "n": len(v), "avgFinish": round(st.mean(r["finish"] for r in v), 1),
                  "top12": round(sum(r["finish"] <= 12 for r in v) / len(v), 3), "top5": round(sum(r["finish"] <= 5 for r in v) / len(v), 3)}
                 for k, v in sorted(by.items())]
        early = [r for r in rows if r["order"] <= 3]; late = [r for r in rows if r["order"] >= 7]
        # does last season's top 5 stay top 5?
        rep = []
        for (y, pid), rk in rank.items():
            is_pos = pid.isalpha() if pos == "DEF" else names.get(pid, {}).get("pos") == "K"
            if is_pos and rk <= 5 and (y + 1, pid) in rank: rep.append(rank[(y + 1, pid)])
        dst[pos] = {"rows": rows, "byOrder": order, "r": round(_r([r["order"] for r in rows], [r["finish"] for r in rows]), 3),
                    "early": {"n": len(early), "avgFinish": round(st.mean(r["finish"] for r in early), 1), "avgPts": round(st.mean(r["pts"] for r in early), 1)},
                    "late": {"n": len(late), "avgFinish": round(st.mean(r["finish"] for r in late), 1), "avgPts": round(st.mean(r["pts"] for r in late), 1)},
                    "repeat": {"n": len(rep), "top5": sum(x <= 5 for x in rep), "top12": sum(x <= 12 for x in rep), "avgNext": round(st.mean(rep), 1)}}
    dst["skipped"] = [{"mgr": m, **v} for m, v in sorted(skipped.items()) if v["DEF"] or v["K"]]
    out["dst"] = dst

    # 2. Transactions: do playoff teams make more moves?
    rows = []
    for y, s in sorted(seasons.items()):
        mv = [t["moves"] for t in s["teams"]]; mu, sd = st.mean(mv), st.pstdev(mv) or 1
        for t in s["teams"]:
            rows.append({"year": y, "mgr": t["mgr"], "moves": t["moves"], "z": (t["moves"] - mu) / sd,
                         "po": t["rank"] <= s["playoffTeams"], "champ": t["final"] == 1})
    po = [r for r in rows if r["po"]]; no = [r for r in rows if not r["po"]]
    t1, p1, d1 = _welch([r["moves"] for r in po], [r["moves"] for r in no])
    t2, p2, d2 = _welch([r["z"] for r in po], [r["z"] for r in no])
    ch = [r for r in rows if r["champ"]]
    out["moves"] = {"po": {"n": len(po), "avg": round(st.mean(r["moves"] for r in po), 1)},
                    "no": {"n": len(no), "avg": round(st.mean(r["moves"] for r in no), 1)},
                    "raw": {"t": t1, "p": p1, "d": d1}, "within": {"t": t2, "p": p2, "d": d2},
                    "champ": {"n": len(ch), "avg": round(st.mean(r["moves"] for r in ch), 1),
                              "aboveAvg": sum(r["z"] > 0 for r in ch)},
                    "years": [min(seasons), max(seasons)]}

    # 3. Draft trends: positions by round, and how the room has changed
    picks = [(r["year"], r["round"], r["pick"], r["pos"]) for r in drafts_flat]
    if S:
        picks += [(2026, p["round"], p["pick"], S["players"][p["pid"]]["pos"]) for p in S["draft"]["picks"]]
    yrs = sorted({p[0] for p in picks})
    POS = ["QB", "RB", "WR", "TE", "K", "DEF"]
    heat = {pos: [round(sum(1 for p in picks if p[1] == r and p[3] == pos) / len(yrs), 2) for r in range(1, 16)] for pos in POS}
    per_year = []
    for y in yrs:
        py = [p for p in picks if p[0] == y]
        first = {pos: min((p[2] for p in py if p[3] == pos), default=None) for pos in POS}
        per_year.append({"year": y, "rbEarly": sum(p[3] == "RB" and p[1] <= 2 for p in py), "wrEarly": sum(p[3] == "WR" and p[1] <= 2 for p in py),
                         "qbEarly": sum(p[3] == "QB" and p[1] <= 5 for p in py), "teEarly": sum(p[3] == "TE" and p[1] <= 5 for p in py),
                         "size": len([p for p in py if p[1] == 1]), "first": first})
    out["trends"] = {"heat": heat, "years": per_year}

    # 4. RB vs. WR under each scoring format
    fp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "formats_src.json")
    if os.path.exists(fp):
        F = json.load(open(fp))
        fmts = {"std": 0, "half": 1, "ppr": 2}
        res = {}
        for f, i in fmts.items():
            curves = {}
            for pos in ("RB", "WR"):
                acc = defaultdict(list)
                for ys, d in F.items():
                    rs = sorted(d[pos], key=lambda r: -r[i])[:72]
                    for k, r in enumerate(rs): acc[k + 1].append(r[i] / r[3])
                curves[pos] = [round(st.mean(acc[k]), 2) for k in range(1, 73)]
            tiers = [{"tier": t + 1, "RB": round(st.mean(curves["RB"][t * 12:(t + 1) * 12]), 2),
                      "WR": round(st.mean(curves["WR"][t * 12:(t + 1) * 12]), 2)} for t in range(6)]
            for t in tiers: t["gap"] = round(t["RB"] - t["WR"], 2)
            res[f] = {"curves": curves, "tiers": tiers}
        out["rbwr"] = {"formats": res, "years": [int(min(F)), int(max(F))]}
    return out
