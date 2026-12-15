"""Fetch historical player data used to grade 2015-2025 drafts and keepers.

Writes history_src.json:
  stats[year][pid] = [fantasy points under that year's league scoring, games played]
  adp[year]        = [{"n": name, "pos": pos, "adp": float, "pid": sleeper id or None}]
  names[pid]       = {"n": full name, "pos": position}

Sources
  - Sleeper season stats: api.sleeper.app/v1/stats/nfl/regular/{year}
  - Sleeper player db:    api.sleeper.app/v1/players/nfl
  - ADP: Fantasy Football Calculator, 12-team. Half-PPR exists from 2018; for 2015-2017 the
         PPR and standard lists are averaged (the league used PPR in 2015, half-PPR after).
League scoring (NFL.com settings pages): 2015 full PPR, 2016-2025 half PPR.
"""
import json, os, re, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "wmffb-site"}
YEARS = range(2015, 2026)
PPR = {2015: 1.0}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
        return json.load(r)


SUFFIX = re.compile(r"\b(jr|sr|ii|iii|iv|v)\b")


def norm(n):
    n = n.lower().replace("’", "'")
    n = re.sub(r"[.'`]", "", n)
    n = SUFFIX.sub("", n)
    n = re.sub(r"[^a-z ]", " ", n)
    return " ".join(n.split())


ALIAS = {  # spellings found in league sheets / FFC
    "rahchaad white": "rachaad white", "jaxson smith njigba": "jaxon smith njigba", "curits samuel": "curtis samuel",
    "tua tagavailoa": "tua tagovailoa", "pat friermuth": "pat freiermuth", "devin duverney": "devin duvernay",
    "josh palmer": "joshua palmer", "aj brown": "aj brown", "dj moore": "dj moore", "tyrone tracy": "tyrone tracy",
    "kenneth walker": "kenneth walker", "brian thomas": "brian thomas", "michael pittman": "michael pittman",
    "marvin jones": "marvin jones", "odell beckham": "odell beckham", "todd gurley": "todd gurley",
    "le veon bell": "leveon bell", "will fuller": "william fuller", "hollywood brown": "marquise brown",
    "nyheim hines": "nyheim miller hines", "steven hauschka": "stephen hauschka", "travis hunter": "travis hunter", "patrick mahomes": "patrick mahomes",
}
TEAMS = {"ARI": "cardinals arizona", "ATL": "falcons atlanta", "BAL": "ravens baltimore", "BUF": "bills buffalo",
         "CAR": "panthers carolina", "CHI": "bears chicago", "CIN": "bengals cincinnati", "CLE": "browns cleveland",
         "DAL": "cowboys dallas", "DEN": "broncos denver", "DET": "lions detroit", "GB": "packers green bay",
         "HOU": "texans houston", "IND": "colts indianapolis", "JAX": "jaguars jacksonville", "KC": "chiefs kansas city",
         "LAC": "chargers los angeles san diego", "LAR": "rams los angeles st louis", "LV": "raiders las vegas oakland",
         "MIA": "dolphins miami", "MIN": "vikings minnesota", "NE": "patriots new england", "NO": "saints new orleans",
         "NYG": "giants new york", "NYJ": "jets new york", "PHI": "eagles philadelphia", "PIT": "steelers pittsburgh",
         "SEA": "seahawks seattle", "SF": "49ers san francisco", "TB": "buccaneers tampa bay", "TEN": "titans tennessee",
         "WAS": "commanders washington redskins football team"}
NICK = {v.split()[0]: k for k, v in TEAMS.items()}
NICK.update({"redskins": "WAS", "football": "WAS", "commanders": "WAS"})


def def_pid(name):
    """'Green Bay Defense', 'Packers DEF', 'GB Packers', 'Cowboys' -> team code."""
    toks = norm(name).split()
    for t in toks:
        if t in NICK: return NICK[t]
    s = " ".join(toks)
    CITY = {"arizona": "ARI", "atlanta": "ATL", "baltimore": "BAL", "buffalo": "BUF", "carolina": "CAR", "chicago": "CHI",
            "cincinnati": "CIN", "cleveland": "CLE", "dallas": "DAL", "denver": "DEN", "detroit": "DET", "green bay": "GB",
            "houston": "HOU", "indianapolis": "IND", "jacksonville": "JAX", "kansas city": "KC", "las vegas": "LV",
            "oakland": "LV", "miami": "MIA", "minnesota": "MIN", "new england": "NE", "new orleans": "NO",
            "philadelphia": "PHI", "pittsburgh": "PIT", "seattle": "SEA", "san francisco": "SF", "tampa bay": "TB",
            "tennessee": "TEN", "washington": "WAS", "san diego": "LAC", "st louis": "LAR"}
    for c, k in CITY.items():
        if s.startswith(c): return k
    for t in toks:
        if t.upper() in TEAMS: return t.upper()
    return None


def build_index(players):
    idx = {}
    for pid, p in players.items():
        pos = p.get("position")
        if pos not in ("QB", "RB", "WR", "TE", "K"): continue
        n = p.get("full_name") or f"{p.get('first_name', '')} {p.get('last_name', '')}"
        k = norm(n)
        idx.setdefault((k, pos), []).append(pid)
        idx.setdefault((k, None), []).append(pid)
    return idx


def match(idx, name, pos, stats_years):
    pos = {"PK": "K", "DST": "DEF", "D/ST": "DEF"}.get(pos, pos)
    if pos == "DEF" or name.lower().endswith(("defense", " def", "d/st")):
        return def_pid(name)
    k = ALIAS.get(norm(name), norm(name))
    cands = idx.get((k, pos)) or idx.get((k, None)) or []
    if len(cands) > 1:  # prefer the one with points in the relevant seasons
        scored = [c for c in cands if any(c in s for s in stats_years)]
        cands = scored or cands
    return cands[0] if cands else None


def main():
    players = get("https://api.sleeper.app/v1/players/nfl")
    idx = build_index(players)
    stats, adp = {}, {}
    for y in YEARS:
        raw = get(f"https://api.sleeper.app/v1/stats/nfl/regular/{y}")
        ppr = PPR.get(y, 0.5)
        st = {}
        for pid, s in raw.items():
            base = s.get("pts_std")
            if base is None: continue
            pts = base + ppr * (s.get("rec") or 0)
            if pts: st[pid] = [round(pts, 2), int(s.get("gp") or 0)]
        stats[y] = st
        if y >= 2018:
            rows = get(f"https://fantasyfootballcalculator.com/api/v1/adp/half-ppr?teams=12&year={y}&position=all")["players"]
            lst = [{"n": r["name"], "pos": r["position"], "adp": r["adp"]} for r in rows]
        else:
            a = {(r["name"], r["position"]): r["adp"] for r in
                 get(f"https://fantasyfootballcalculator.com/api/v1/adp/ppr?teams=12&year={y}&position=all")["players"]}
            b = {(r["name"], r["position"]): r["adp"] for r in
                 get(f"https://fantasyfootballcalculator.com/api/v1/adp/standard?teams=12&year={y}&position=all")["players"]}
            keys = set(a) | set(b)
            lst = [{"n": k[0], "pos": k[1], "adp": round((a.get(k, b.get(k)) + b.get(k, a.get(k))) / 2, 1)} for k in keys]
        lst.sort(key=lambda r: r["adp"])
        for r in lst:
            r["pos"] = {"PK": "K", "DST": "DEF"}.get(r["pos"], r["pos"])
            r["pid"] = match(idx, r["n"], r["pos"], [st])
        adp[y] = lst
        miss = [r["n"] for r in lst if not r["pid"]]
        print(y, "stats", len(st), "adp", len(lst), "unmatched", len(miss), miss[:6])
    names = {}
    used = {r["pid"] for l in adp.values() for r in l if r["pid"]} | {p for s in stats.values() for p in s}
    for pid in used:
        p = players.get(pid) or {}
        names[pid] = {"n": p.get("full_name") or (f"{p.get('first_name', '')} {p.get('last_name', '')}".strip() or pid),
                      "pos": p.get("position") or "DEF"}
    # keep only players who scored or had ADP, to keep the file small
    out = {"stats": stats, "adp": adp, "names": names, "index": {}}
    # name index for later matching of league names (round-1 picks, keepers)
    for (k, pos), pids in idx.items():
        if pos: out["index"][f"{k}|{pos}"] = [p for p in pids if p in names]
    out["index"] = {k: v for k, v in out["index"].items() if v}
    path = os.path.join(HERE, "history_src.json")
    json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("wrote", path, os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main()
