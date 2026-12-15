# WMFFB: West Milford Fantasy Football league history

A static website for league members covering champions, season-by-season standings and brackets, manager profiles, head-to-head records, all-time records, and advanced analytics (all-play records, luck index, consistency, scoring heatmaps, playoff odds, power rankings, and draft-slot outcomes).

No build step and no dependencies. GitHub Pages serves the `docs/` folder as-is.

## Pages

| Page | What's there |
|---|---|
| 2026 Season | Live scoreboard straight from Sleeper, standings with recent form, weekly results, lineup efficiency (points left on the bench), injury luck (draft value lost to injured players, weighted by round and keepers), schedule swap (every team's record with every other team's schedule), waiver-wire hits and trade winners (points the new players scored in the starting lineup), close games and blowouts, trades, transactions, rosters |
| Home | Reigning champion, current-season table with all-play record, luck and playoff odds, legacy-score leaders, and a champions timeline |
| Seasons | Every season 2010–present: standings, playoff bracket, consolation games, PF-vs-PA scatter, first round of the draft |
| Managers | Career cards, the **legacy score** (total and per season), all-play records and schedule luck, and a dynasty / drought tracker. Each profile adds legacy by season, all-play by season, full-draft grade, per-season draft grades, position habits (when they take a QB, TE, kicker and defense, RBs vs. WRs early), first-round picks, keepers, playoff clutch, close-game record, finish by season, rivalries, weekly-score stats and team names |
| Head-to-Head | Regular-season and playoff win/loss heatmap, a lookup for any two managers, and rivalry cards (most played, most lopsided, dead even, playoff rivalries) |
| Records | Sortable all-time leaderboard, single-season and single-week records, weekly high/low-score counts, most points in a loss and fewest in a win, title games, playoff blowouts and nail-biters |
| Analytics | Luck index, scoring vs. consistency, all-play standings, weekly heatmap, playoff odds and power-rank lines, career luck, draft slot vs. finish, where titles come from, regression to the mean, playoff clutch, close-game records, and transactions vs. winning (including whether playoff teams make more moves: Welch's t-test and Cohen's d) (season moves vs. win %, standardized within each season, 2015–present) |
| Draft & Keepers | Draft research (RB vs. WR value by scoring format, positions by round 2017–2026, when each position goes first, whether early defenses and kickers pay off, who skips them), full 2026 Sleeper draft board, past draft boards 2017–2025 (year picker; `#/draft/2019` links straight to a year), draft grades, best values and busts by position, keepers, every first round since 2015, and round-1 position trends |
| Draft Retro | Full-draft report card 2017–2025 (every pick vs. ADP, career and per-season grades, early/mid/late-round skill, draft quality vs. win %, a graded board for each year, best late picks and worst early busts), all-time first-round report card (every round-1 pick 2015–2026 vs. ADP and how the player finished), keeper value 2024–2026, and the full 2026 draft vs. ADP: report card with curved grades, points over ADP expectation, reaches vs. steals, best and worst picks, and every pick by manager |

## Data sources

- **Sleeper (2026 onward)**: league `1389635907899912192`. `scripts/fetch_sleeper.py` pulls standings, every matchup, the full draft, transactions, rosters and player season stats from Sleeper's public API (no login). Player points use the league's own scoring settings. The 2026 page also loads the current week's scores live in the browser.
- **ADP**: Sleeper's preseason half-PPR average draft position, pulled by `fetch_sleeper.py`. Fantasy Football Calculator's free ADP was checked as a cross-source (0.92 correlation) but it skips some players, including Drake London and Joe Burrow. FantasyPros needs a sign-in.
- **NFL.com league-history export** (`league-3329214-raw-2026-08-01.zip` in Drive): owners, regular-season standings, final standings, playoff and consolation brackets, and round-1 draft results for 2015–2025. `scripts/parse_nfl.py` turns it into `scripts/nfl.json`.
- **Stats Corner sheets (2020–2026)**: weekly scores and W/L, used for all-play, luck, consistency and heatmaps, plus 2026 playoff odds and power rankings.
- **ClickyDraft** (2017–2025): every pick of every draft, with keeper flags for 2024–25. `scripts/fetch_clicky.py` reads the public share boards (no login) into `scripts/clicky_drafts.json`. Teams are mapped to managers by ClickyDraft account in `build_data.py` (`CLICKY_USER`), since team names changed most years. These boards also give the true pick order: NFL.com's export lists 2016–2020 round 1 in team order, not draft order.
- **RB vs. WR study** (`scripts/fetch_formats.py` → `scripts/formats_src.json`): standard, half-PPR and PPR season points for the top 84 RBs and WRs each year 2015–2025, from Sleeper. The Research folder's D/ST, transactions and draft-trend sheets inspired the other research sections.
- **WMFFB – Head-to-Head Matchups** sheet: regular-season head-to-head matrix.
- **WMFFB – Regular Season** sheet: 2010–2014 members and all-time title counts.
- **WMFFB – Keeper Eligibility** sheet: keepers for 2024, 2025 and 2026 (the TRUE rows).
- **Historical player data** (`scripts/fetch_history.py` → `scripts/history_src.json`): Sleeper season stats for 2015–2025, re-scored with league settings (full PPR in 2015, half-PPR since), plus Fantasy Football Calculator 12-team ADP (half-PPR from 2018, PPR and standard averaged for 2015–17). Used to grade first-round picks and keepers.

## Legacy score

`scripts/history_extra.py` (`W_LEG`). Each season: title 40 (a shared title splits it), title-game appearance 20, playoff berth 10, #1 seed 5, 1 per regular-season win, 0.5 per all-play expected win (all-play % × games, which strips out schedule luck), 5 × points for ÷ league average, last place −5. Each pre-2015 title adds 40 to the total. The total rewards longevity, and the per-season average (2015 onward) rewards rate. The current season counts wins and points until its playoffs finish.

## Updating each week

1. Run `python scripts/fetch_sleeper.py`. It pulls the latest from Sleeper into `scripts/sleeper_2026.json`.
2. Optional: paste the newest playoff odds and power ranks from Stats Corner into `scripts/weekly_src.py`.
3. Run `python scripts/build_data.py`. It rewrites `docs/data/league.js`.
4. Commit and push. GitHub Pages redeploys on its own.

After a ClickyDraft draft, add its ids to `DRAFTS` in `fetch_clicky.py` and run it. At season's end, re-download the NFL.com history pages, re-run `parse_nfl.py <export-folder> scripts/nfl.json`, then run `build_data.py`.

## Look and feel

The theme matches the personal-projects section of [matt-albar.github.io](https://matt-albar.github.io/): Fraunces headings, Inter body text, and the charcoal / Persian green / saffron / burnt sienna palette. Data colors (teal for good, sienna for bad, gray in the middle) passed the dataviz palette validator in light and dark mode. Both sites store the light/dark choice under the same `theme` key, so the setting carries between them.

## Preview locally

```
python -m http.server 8766 --directory docs
```

Then open http://localhost:8766.

## Known data gaps

- 2010–2014: only members and title counts survive. The All-Time sheet credits one pre-2015 title each to Matt, Conor, Jason, Nick and Sean, but not the years.
- 2022: NFL.com lists Jason as champion. League records split that title with Nick, and the site follows the league.
- Chris: NFL.com shows four titles (2016, 2019, 2020, 2023). The All-Time sheet says three.
- 2026 keepers: the Keeper Eligibility sheet marks Brian Thomas Jr. as kept by Stephen, but Sleeper shows Dan drafting him at pick 96. The site follows Sleeper.
- Injury luck: Sleeper doesn't say why a player sat, so any game a drafted player missed while his team played counts (suspensions excluded). Tuning knobs (`KEEPER_ROUNDS_EARLIER`, the known-out statuses) are at the top of the injury section in `scripts/sleeper_merge.py`.
- All-play before 2020 is estimated from season points (r = 0.96 with measured all-play %, typical miss about 4 points of win %), because there are no weekly scores.
- Weekly analytics cover 2020 onward (Stats Corner sheets). Two sheet totals differ from NFL.com's season points: Dan 2020 (−33), and Conor 2022 (−3.5). Season tables use NFL.com, and weekly charts use the sheets.
- Drafts: full boards exist for 2017–2026 (ClickyDraft, then Sleeper). 2015–2016 only survive as NFL.com's round 1, and 2016's pick order wasn't saved, so 2016 is left out of the draft-slot analysis.
- Draft grading: Fantasy Football Calculator's 2022 ADP only covers 124 players and 2025's 156, so late picks in those years are judged against the end of the ADP list. Two picks have no stats match (Tucker McCann 2021, Travis Hunter 2025).
- Close games and schedule swap need weekly opponents, which only exist for 2026 (Sleeper) and playoff games.
- Keepers before 2024 weren't marked in the Keeper Eligibility sheet.
- Matt 2022 week 2: the sheet repeats week 1's 131.82. NFL.com confirms week 1, so week 2 is set to 142.12, the value that makes the season total match NFL.com.

## Caching

GitHub Pages lets browsers cache files for 10 minutes. `scripts/stamp_assets.py` adds a content hash to the CSS, data and JS links in `docs/index.html` so a normal reload picks up a new deploy. `build_data.py` runs it automatically; after editing `app.js` or `style.css` by hand, run `python scripts/stamp_assets.py` before committing.
