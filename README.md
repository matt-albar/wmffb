# WMFFB: West Milford Fantasy Football league history

A static website for league members covering champions, season-by-season standings and brackets, manager profiles, head-to-head records, all-time records, and advanced analytics (all-play records, luck index, consistency, scoring heatmaps, playoff odds, power rankings, and draft-slot outcomes).

No build step and no dependencies. GitHub Pages serves the `docs/` folder as-is.

## Pages

| Page | What's there |
|---|---|
| 2026 Season | Live scoreboard straight from Sleeper, standings with recent form, weekly results, lineup efficiency (points left on the bench), injury luck (draft value lost to injured players, weighted by round and keepers), close games and blowouts, trades, transactions, rosters |
| Home | Reigning champion, current-season table with all-play record, luck and playoff odds, and a champions timeline |
| Seasons | Every season 2010–present: standings, playoff bracket, consolation games, PF-vs-PA scatter, first round of the draft |
| Managers | Career cards and a profile per manager: finish by season, rivalries (nemesis / favorite opponent), weekly-score stats, team names |
| Head-to-Head | Regular-season and playoff win/loss heatmap, plus a lookup for any two managers |
| Records | Sortable all-time leaderboard, single-season and single-week records, title games, playoff blowouts and nail-biters |
| Analytics | Luck index, scoring vs. consistency, all-play standings, weekly heatmap, playoff odds and power-rank lines, career luck, draft slot vs. finish, and transactions vs. winning (season moves vs. win %, standardized within each season, 2015–present) |
| Draft & Keepers | Full 2026 Sleeper draft board, draft grades, best values and busts by position, keepers, every first round since 2015, and round-1 position trends |
| Draft Retro | How each manager's picks worked out vs. ADP (Sleeper's preseason half-PPR ADP): report card with curved grades, points over ADP expectation, reaches vs. steals, best and worst picks, keepers vs. ADP, and every pick by manager |

## Data sources

- **Sleeper (2026 onward)**: league `1389635907899912192`. `scripts/fetch_sleeper.py` pulls standings, every matchup, the full draft, transactions, rosters and player season stats from Sleeper's public API (no login). Player points use the league's own scoring settings. The 2026 page also loads the current week's scores live in the browser.
- **ADP**: Sleeper's preseason half-PPR average draft position, pulled by `fetch_sleeper.py`. Fantasy Football Calculator's free ADP was checked as a cross-source (0.92 correlation) but it skips some players, including Drake London and Joe Burrow. FantasyPros needs a sign-in.
- **NFL.com league-history export** (`league-3329214-raw-2026-08-01.zip` in Drive): owners, regular-season standings, final standings, playoff and consolation brackets, and round-1 draft results for 2015–2025. `scripts/parse_nfl.py` turns it into `scripts/nfl.json`.
- **Stats Corner sheets (2023–2026)**: weekly scores and W/L, used for all-play, luck, consistency and heatmaps, plus 2026 playoff odds and power rankings.
- **WMFFB – Head-to-Head Matchups** sheet: regular-season head-to-head matrix.
- **WMFFB – Regular Season** sheet: 2010–2014 members and all-time title counts.
- **WMFFB – Keeper Eligibility** sheet: current keepers.

## Updating each week

1. Run `python scripts/fetch_sleeper.py`. It pulls the latest from Sleeper into `scripts/sleeper_2026.json`.
2. Optional: paste the newest playoff odds and power ranks from Stats Corner into `scripts/weekly_src.py`.
3. Run `python scripts/build_data.py`. It rewrites `docs/data/league.js`.
4. Commit and push. GitHub Pages redeploys on its own.

At season's end, re-download the NFL.com history pages, re-run `parse_nfl.py <export-folder> scripts/nfl.json`, then run `build_data.py`.

## Look and feel

The theme matches the personal-projects section of [matt-albar.github.io](https://matt-albar.github.io/): Fraunces headings, Inter body text, and the charcoal / Persian green / saffron / burnt sienna palette. Data colors (teal for good, sienna for bad, gray in the middle) passed the dataviz palette validator in light and dark mode. Both sites store the light/dark choice under the same `theme` key, so the setting carries between them.

## Preview locally

```
python -m http.server 8765 --directory docs
```

Then open http://localhost:8765.

## Known data gaps

- 2010–2014: only members and title counts survive. The All-Time sheet credits one pre-2015 title each to Matt, Conor, Jason, Nick and Sean, but not the years.
- 2022: NFL.com lists Jason as champion. League records split that title with Nick, and the site follows the league.
- Chris: NFL.com shows four titles (2016, 2019, 2020, 2023). The All-Time sheet says three.
- 2026 keepers: the Keeper Eligibility sheet marks Brian Thomas Jr. as kept by Stephen, but Sleeper shows Dan drafting him at pick 96. The site follows Sleeper.
- Injury luck: Sleeper doesn't say why a player sat, so any game a drafted player missed while his team played counts (suspensions excluded). Tuning knobs (`KEEPER_ROUNDS_EARLIER`, the known-out statuses) are at the top of the injury section in `scripts/sleeper_merge.py`.
- Weekly analytics only cover 2023 onward, because earlier seasons don't have weekly scores in the sheets.
