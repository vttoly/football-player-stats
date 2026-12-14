# Football Player Stats

An interactive database of real statistics of players from Europe's top 5 leagues
(Premier League, La Liga, Bundesliga, Serie A, Ligue 1).
No build step, no installation and no external libraries – plain HTML/CSS/JavaScript.

## Running it

Open `index.html` in your browser – or start a local server:

```bash
python3 -m http.server 8000
```

Then go to <http://localhost:8000>.

### Website (GitHub Pages)

`.github/workflows/pages.yml` publishes the page on GitHub Pages – on every push to the default branch, after each
successful data update and by hand (**Actions → Deploy website → Run workflow**). Only the files the page needs are
published (`index.html`, `styles.css`, `app.js`, `data/*.js`, `LICENSE`), not the scripts, tests or the repository's
history. One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**. For a private
repository, Pages needs a paid GitHub plan (Pro, Team or Enterprise); the site itself is public either way.

## Features

**Selected player** (top of the page)
- **Player search** and season picker – clicking a row in the database also selects the player here
- **Key figure tiles** with the change from last season
- **Last 5 matches** of the player's club with results, a form strip (W/D/L) and the next fixture – current season only

**Player dashboard**
- **Click any row** in the database (or *Open dashboard* next to the selected player) to open a dashboard for that player
- **Key figures** fitting the player's position, with last season's value (change ▲/▼ for rates per 90 minutes and percentages)
- **Comparison with players of the same position**: rating score (0–100), rank, and a percentile bar per metric –
  same comparison group and metrics as in *Best players by position*; switch between the player's seasons
- **Similar players**: the five players of the same position group and season with the most similar playing style –
  each player's percentile in up to 21 style metrics (goals, shots, chance creation, progression, dribbles, crosses,
  defending …; for goalkeepers save %, goals against, clean sheets, PSxG−GA, saves – since 2025/26 only the about
  9 that FBref still publishes), similarity = 100 − the average gap
  between the percentiles. Filter *All / Younger / Same league / Other leagues*; each row says where the players are closest and
  where they differ most; *Compare* adds a player to the comparison, a click on the name opens their dashboard
- **Player comparison**: *Compare with* adds up to two more players of the same season – their key figures side by
  side (best value marked ★), rating score and rank, and one coloured percentile bar per player and metric, all
  measured against the main player's comparison group. Click a player's name to make them the main player, ✕ to remove
  them; the season buttons and the Cups / CL / EL switches apply to everyone
- Closes with ✕, Esc or a click outside

**Club view**
- **Click a club name** (database, player header, dashboard) to open the club view for that season; switch seasons,
  or another club of the same league with the *Club* menu
- **Key figures**: players used, squad market value, average age (weighted by minutes), top scorer, most assists, best
  rating score
- **Recent results and next matches** (current season; league and Champions League)
- **Squad** by position group – age, matches, minutes, goals, assists, rating score, market value, contract – sortable
  within the groups; a click on a name opens the player's dashboard. Players who changed clubs mid-season are marked ↔
  (their stats cover both clubs). The Cups / CL / EL switches apply here too

**Player database**
- One row per player and season, across all leagues; sort by clicking a column header, paging with 25–250 rows per page
- **Choose your columns**: about 100 stats in groups (playing time, attacking, creation & passing,
  defending, discipline, goalkeeping, **per 90 minutes**), incl. derived ones such as G+A, G−xG, pass completion %
- **Position presets** (Goalkeeper, Defender, Midfielder, Forward): one click sets the matching columns
  (season totals, per-90 values and rates), the position filter and a fitting sort order
- **Role** column: the detailed position from Transfermarkt (Centre-Back, Left Winger …)
- **Market value** (MV €m, shown by default), peak value, height, stronger foot and contract end from Transfermarkt –
  sortable and filterable like any other column; also in the player header, the dashboard, the comparison table and
  the similar players list
- **Filters**: name, season, league, club, nation, position and role (multi-select with search), age range, minimum minutes,
  plus any number of **stat filters** (e.g. “xG ≥ 5”, “Goals per 90 ≥ 0.5”)
- Columns without a single value for the current filters (e.g. xG for 2025/26 and later) are hidden
  automatically and come back as soon as the filters include data for them
- **Saved filters**: give the current filter a name and load it again later
- **CSV export** of the filtered rows with the chosen columns
- Columns, filters, sorting and page size are **remembered** in the browser (localStorage), as are saved filters

**Best players by position** (scroll down below the database)
- Top 5 per **position group** by a **rating score (0–100)**: goalkeepers, centre-backs, full-backs, central
  midfielders (defensive + central), attacking midfielders, wingers and strikers – with its own season,
  league ("All leagues" = all top 5 leagues) and minimum-minutes filters
- The score is the average of the player's percentile ranks in the chosen metrics, compared with all players
  of the same position group in the top 5 leagues; the page explains the calculation, and clicking a player
  shows every value and percentile behind the score
- The groups come from each player's **detailed position on Transfermarkt** (see *Data*); players without one are
  compared by their FBref main position in the dashboard (goalkeepers always count as goalkeepers)
- Each position has a default set of metrics, which can be changed with the *Metrics* button (remembered in the browser).
  Metrics a season has no data for are left out; if fewer than 6 remain (2025/26 onwards, see *Data*), the score is
  marked as a rough one

**League comparison** (*Rated against: All leagues / Own league*)
- One switch for the whole page – under *Best players by position*, in the player dashboard and in the club view
- *All leagues* (default): ratings and percentiles against the same position group in all top 5 leagues – comparable
  across leagues
- *Own league*: only against the same position group in the player's own league (players who changed leagues
  mid-season: both leagues). With the league filter this gives a **ranking per league**; the dashboard always shows
  the rank in both groups (e.g. “Rank 4 of 22 in the Bundesliga · 11 of 108 in all top 5 leagues”), and in the player
  comparison each player is measured against their own league

**League + cups / Champions League / Europa League**
- Three switches at the top (and in the player dashboard): **Cups**, **CL**, **EL** – any combination. Switched on,
  matches, minutes, goals, assists and cards – and everything built only from them (G+A, per-90 values of these, the
  minimum minutes, the best-players rating) – also count those games: domestic cups (DFB-Pokal, Copa del Rey, FA Cup,
  Coppa Italia), Champions League, Europa League. Such columns get a small **+** in the table header, and tiles say
  e.g. “incl. Cup + CL”
- All other stats (xG, shots, tackles …) only exist for league games, so they stay league-only, and their per-90 values
  use league minutes – the two kinds are never mixed in one number
- Separate column groups **Domestic cup**, **Champions League** and **Europa League** (matches, minutes, goals, assists,
  G+A, cards) in the column picker, and a summary line per competition in the player dashboard
- Two seasons with data for different competitions (2026/27 has none) are compared league-only (marked “league only”)
- The choice is remembered in the browser

**General**
- **16:9 layout** on large screens: the first screen is a 16:9 frame that fits the browser window (with bars
  left/right if the window is wider) – selected player on the left, database on the right; the left column
  and the table scroll in themselves. Below it the page scrolls on to the best players.
  Below 1000 × 560 px (e.g. phones) the page keeps a normal layout
- Light/dark mode, works on phones

## Data

Source: the Kaggle datasets [“Football Players Stats” by Hubert Sidorowicz](https://www.kaggle.com/datasets/hubertsidorowicz/football-players-stats-2026-2027)
(sourced from [FBref](https://fbref.com), MIT licence) – currently the **2024/25, 2025/26 and 2026/27** (ongoing) seasons.
FBref's advanced stats in the 2024/25 file (xG, npxG, xAG, progressive passes …) originally come from Opta (Stats Perform).

Note: only the 2024/25 file contains every statistic – since 2025/26 FBref has no xG and few advanced stats
(no npxG, xAG, key passes, tackles, blocks, clearances, ball recoveries, progressive passes/carries, pass completion,
take-ons, aerial duels, PSxG …). The app hides those metrics for these seasons and says so; ratings, similar players
and the dashboard's key figures use the stats that remain. (Earlier versions filled the gaps from FotMob; that was
dropped because FotMob's terms do not allow reusing its data.)
Players who changed clubs during a season are combined per season (club shown as e.g. “Lens / Manchester City”).

Club results come from the Kaggle dataset [“Live European Football Match Results” by Adrian Julius Aluoch](https://www.kaggle.com/datasets/adrianjuliusaluoch/live-european-football-match-results)
(sourced from football-data.org, updated daily, licence [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) –
non-commercial use only). It covers league and Champions League matches; domestic cups, the Europa League
and the Conference League are not included. Club names are mapped to the player data via `CLUB_ALIASES`
in `scripts/update_data.py`. As football-data.org requires, the footer says “Football data provided by the
Football-Data.org API”; it also names the licence and that the data was filtered and club names adapted (CC BY-NC-SA).

Domestic cup, Champions League and Europa League stats come from the Kaggle dataset [“Football Data from Transfermarkt” by David Cariboo](https://www.kaggle.com/datasets/davidcariboo/player-scores)
(CC0), one row per player and game, for **2024/25 and 2025/26**. Domestic cups: **DFB-Pokal, Copa del Rey, FA Cup,
Coppa Italia** – the Coupe de France and the EFL Cup are not in the dataset. Champions League and Europa League: league
phase and knockout rounds (no qualifying). Not covered: 2026/27 – the dataset's updates are paused since July 2026;
its 2025/26 data ends in early May 2026, so the finals of the DFB-Pokal, FA Cup, Coppa Italia, Champions League and
Europa League are missing. Early cup rounds between lower-league clubs have no player data there, which does not affect
top-5-league players. Players are matched by name, year of birth and league, else surname or similar spelling plus
league minutes (over 99 %).

Detailed positions (Role column and the position groups of the comparisons) come from the same Transfermarkt dataset:
one position per player as of mid-2026, not per season. Matched by name, year of birth and league as above, players
only in 2026/27 by name, year of birth and their club's league, or by an exact name and year of birth that exist only
once (summer 2026 transfers) – over 99 % of 2024/25 and 2025/26 players, about 90 % of 2026/27 players.

Market values, height, stronger foot and contract end come from the same dataset and players (`players.csv`,
`player_valuations.csv`). Its valuations end in June 2026, so a season's market value is the last valuation up to the
season's end (30 June) – for 2026/27 the one from before the season – and the month of that valuation is shown with it.
Valuations older than the season's calendar year are left out. Contracts are as of mid-2026; those that had run out by
then (or would within two months) are left out, because renewals and summer transfers are missing. Market value for
2024/25 / 2025/26 / 2026/27: 2,574 / 2,521 / 1,809 players.

### Updating the data

```bash
python3 scripts/update_data.py
```

The script finds all of the author's seasons on Kaggle (including future ones), downloads them to
`data/raw/` and builds the player data in `data/`. It needs a
[Kaggle API token](https://www.kaggle.com/settings) – either as `~/.kaggle/kaggle.json`,
as the environment variables `KAGGLE_USERNAME`/`KAGGLE_KEY`, or as `KAGGLE_API_TOKEN`.
It also downloads the match results and builds `data/matches.js`; reading that file needs
`pip install pyarrow`. With `--offline` it only rebuilds from files already downloaded.

The cup and European stats and the detailed positions are a separate step that reads the player files and only
writes `data/cups.js`, `data/positions.js` and `data/profiles.js`:

```bash
python3 scripts/update_cups.py
```

It downloads the Transfermarkt files to `data/raw/transfermarkt/` (about 290 MB; same Kaggle token), and
`--offline` rebuilds from them.

### Tests

```bash
python3 -m unittest discover -s tests -v
```

The tests cover the data scripts on small made-up data (no network, no extra packages): parsing the Kaggle CSVs,
merging mid-season transfers, writing and reading the compact data files, matching
Transfermarkt players to ours (incl. namesakes in the same league – the Peque / Roberto Fernández case), the position
and profile files, and `scripts/check_update.py`. They run on every push and pull request
(`.github/workflows/tests.yml`) and before each automatic update.

### Automatic updates (GitHub Action)

`.github/workflows/update-data.yml` runs both scripts once a day (04:23 UTC) and commits the new data to the
branch it runs on (the default branch) – only if something actually changed. It can also be started by hand:
**Actions → Update data → Run workflow**.

Setup: add your Kaggle credentials as repository secrets (**Settings → Secrets and variables → Actions**):
either `KAGGLE_API_TOKEN`, or `KAGGLE_USERNAME` and `KAGGLE_KEY` (from `kaggle.json`).

After the build, `scripts/check_update.py` compares the new files with the last commit. It rejects the update
(the run fails, nothing is committed) if a file does not parse, a season is missing or a season has lost more than
10 % of its players, and it drops changes that only touch the date stamps. The run's summary lists what changed.
GitHub pauses scheduled workflows in public repositories after 60 days without activity in the repository; it
then sends an e-mail, and the workflow can be switched back on in the Actions tab.

## Files

```
index.html             page layout
styles.css             styling (incl. dark mode)
app.js                 columns, filters, database table, selected player
data/players.js        index of the player data: seasons, available stats, file names
data/players-*.js      compact player data, one file per season (loaded on demand)
data/matches.js        recent and upcoming club matches (generated by scripts/update_data.py)
data/cups.js           cup, Champions League and Europa League stats per player and season (scripts/update_cups.py)
data/positions.js      detailed position per player from Transfermarkt (scripts/update_cups.py)
data/profiles.js       market value per season, peak value, height, foot, contract end (scripts/update_cups.py)
scripts/update_data.py Kaggle download, merging transfers, processing
scripts/update_cups.py Transfermarkt download, matching to our players, cup / European totals
scripts/check_update.py checks a data update before the GitHub Action commits it
tests/                 tests of the data scripts (python3 -m unittest discover -s tests)
LICENSE                MIT licence for the code (not the data – see Licence)
.github/workflows/update-data.yml  daily data update
.github/workflows/tests.yml        tests on every push and pull request
.github/workflows/pages.yml        publishes the website on GitHub Pages
```

## Performance

- The player data is split by season. Only the newest season is needed for the first view;
  older seasons load in the background (for the database and the change vs. last season) or when you pick them.
- Per season, only the stats that exist in that season are stored, repeated text (club, league,
  nation, position) is stored once in a lookup list, and empty goalkeeper columns are left out
  for outfield players – 0.9 MB in total instead of 2.2 MB.
- Season files are requested with `?v=<generated date>`, so browsers can cache them and still
  pick up new data after an update.
- All scripts use `defer`, so the page renders while they download.
- The database caches the filtered and sorted rows and only renders the current page.

## Licence

The code – `index.html`, `styles.css`, `app.js`, `scripts/`, `tests/` and the workflows – is released under the
[MIT licence](LICENSE).

The MIT licence does not cover the data in `data/`. Each file keeps the licence of the dataset it is built from:

| Files | Built from | Licence |
|---|---|---|
| `data/players.js`, `data/players-*.js` | [“Football Players Stats” by Hubert Sidorowicz](https://www.kaggle.com/datasets/hubertsidorowicz/football-players-stats-2026-2027), sourced from [FBref](https://fbref.com) (2024/25 advanced stats originally from Opta) | MIT |
| `data/matches.js` | [“Live European Football Match Results” by Adrian Julius Aluoch](https://www.kaggle.com/datasets/adrianjuliusaluoch/live-european-football-match-results), sourced from the [football-data.org](https://www.football-data.org) API – filtered to the clubs in the player data, club names adapted | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| `data/cups.js`, `data/positions.js`, `data/profiles.js` | [“Football Data from Transfermarkt” by David Cariboo](https://www.kaggle.com/datasets/davidcariboo/player-scores), sourced from [Transfermarkt](https://www.transfermarkt.com) | CC0 1.0 |

`data/matches.js` is therefore shared under CC BY-NC-SA 4.0 as well: it may be reused only non-commercially, with
attribution (“Football data provided by the Football-Data.org API”) and under the same licence. The Kaggle licences
cover those datasets; the original sources (FBref, football-data.org, Transfermarkt) have their own terms of use.
Each data file names its source and licence in its first lines, since the files are also published on their own
(GitHub Pages), next to the MIT `LICENSE` of the code.

## Disclaimer and privacy

- A private, non-commercial project, not affiliated with FBref / Sports Reference, Opta (Stats Perform),
  Transfermarkt, football-data.org, Kaggle, the leagues or the clubs. Club and competition names belong to their owners.
- No guarantee that the data is complete or correct. Market values are Transfermarkt's estimates, not actual transfer
  fees. Rating scores, percentiles and similar players are this project's own calculations.
- The website sets no cookies, uses no tracking or analytics and loads nothing from other servers. Settings (columns,
  filters, saved filters, light/dark mode) are kept only in the visitor's browser (`localStorage`). The site is hosted on
  GitHub Pages, where GitHub logs visitors' IP addresses (see
  [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)).
- The website's footer says all of this as well.
