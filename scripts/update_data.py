#!/usr/bin/env python3
"""Downloads the data from Kaggle and builds data/players*.js and data/matches.js for the app.

Sources:
  - Player stats: Kaggle datasets "Football Players Stats (YYYY-YYYY)" by hubertsidorowicz
    (FBref data for Europe's top 5 leagues, MIT licence). Since 2025/26 FBref has no xG and few
    advanced stats; those stay empty (the app hides them for these seasons).
  - Club results: Kaggle dataset "Live European Football Match Results" by adrianjuliusaluoch
    (football-data.org data, CC BY-NC-SA 4.0). Reading it needs pyarrow: pip install pyarrow

Usage:
    python3 scripts/update_data.py              # download + build
    python3 scripts/update_data.py --offline    # only build from the CSVs already in data/raw/

Credentials (any one of):
    - environment variables KAGGLE_USERNAME and KAGGLE_KEY
    - file ~/.kaggle/kaggle.json  ({"username": "...", "key": "..."})
    - environment variable KAGGLE_API_TOKEN (new-style token starting with KGAT_)
    - a proxy that injects the credentials itself (nothing to do then)
"""
import argparse
import base64
import csv
import io
import json
import os
import re
import sys
import unicodedata
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
OUT_FILE = ROOT / "data" / "players.js"
MATCH_FILE = ROOT / "data" / "matches.js"
MATCH_RAW = RAW_DIR / "football_matches.parquet"
MATCH_DATASET = "adrianjuliusaluoch/live-european-football-match-results"
API = "https://www.kaggle.com/api/v1"
OWNER = "hubertsidorowicz"
SLUG_RE = re.compile(r"^football-players-stats-(\d{4})-(\d{4})$")

# Licence notes at the top of the generated data files: the files are published on their own (GitHub Pages),
# and the data is not under the MIT licence of the code
PLAYER_NOTICE = (
    "// Data: \u201cFootball Players Stats\u201d by Hubert Sidorowicz on Kaggle (MIT licence), sourced from FBref\n"
    "// (https://fbref.com); the 2024/25 advanced stats (xG etc.) originally come from Opta. Processed by this project.\n"
)
MATCH_NOTICE = (
    "// Data: \u201cLive European Football Match Results\u201d by Adrian Julius Aluoch on Kaggle, filtered to the clubs\n"
    "// in the player data, club names adapted. Football data provided by the Football-Data.org API.\n"
    "// Licence of this file: CC BY-NC-SA 4.0 (https://creativecommons.org/licenses/by-nc-sa/4.0/), not the MIT licence of the code.\n"
)
TRANSFERMARKT_NOTICE = (
    "// Data: \u201cFootball Data from Transfermarkt\u201d by David Cariboo on Kaggle (CC0 1.0), sourced from Transfermarkt\n"
    "// (https://www.transfermarkt.com). Processed by this project; market values are Transfermarkt's estimates.\n"
)

# ---------------------------------------------------------------- Download


def auth_header():
    token = os.environ.get("KAGGLE_API_TOKEN")
    if token:
        return {"Authorization": f"Bearer {token}"}
    user, key = os.environ.get("KAGGLE_USERNAME"), os.environ.get("KAGGLE_KEY")
    cfg = Path.home() / ".kaggle" / "kaggle.json"
    if not (user and key) and cfg.exists():
        data = json.loads(cfg.read_text())
        user, key = data.get("username"), data.get("key")
    if user and key:
        cred = base64.b64encode(f"{user}:{key}".encode()).decode()
        return {"Authorization": f"Basic {cred}"}
    return {}


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "football-stats-updater", **auth_header()})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.read()


def download_all():
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    datasets = json.loads(fetch(f"{API}/datasets/list?user={OWNER}&search=football-players-stats"))
    slugs = sorted({d["ref"].split("/")[1] for d in datasets if SLUG_RE.match(d["ref"].split("/")[1])})
    if not slugs:
        sys.exit("No matching datasets found on Kaggle.")
    for slug in slugs:
        y1, y2 = SLUG_RE.match(slug).groups()
        name = f"players_data-{y1}_{y2}.csv"
        print(f"Downloading {OWNER}/{slug}/{name} …")
        blob = fetch(f"{API}/datasets/download/{OWNER}/{slug}/{name}")
        if blob[:2] == b"PK":  # sometimes served as a ZIP
            with zipfile.ZipFile(io.BytesIO(blob)) as z:
                blob = z.read(z.namelist()[0])
        (RAW_DIR / name).write_bytes(blob)
    print(f"Downloading {MATCH_DATASET}/{MATCH_RAW.name} …")
    MATCH_RAW.write_bytes(fetch(f"{API}/datasets/download/{MATCH_DATASET}/{MATCH_RAW.name}"))

# ---------------------------------------------------------------- Build


# Output field -> column names in the Kaggle CSV (first one present wins).
# The "_stats_misc" variants come first because the large 2024/25 file contains
# same-named columns from other tables (e.g. "Fld" = shot-creating action from a foul).
NUM_FIELDS = {
    # Basic
    "mp": ["MP"], "starts": ["Starts"], "min": ["Min"], "gls": ["Gls"], "ast": ["Ast"],
    "pk": ["PK"], "pkatt": ["PKatt"], "crdy": ["CrdY"], "crdr": ["CrdR"],
    # Shooting
    "sh": ["Sh"], "sot": ["SoT"],
    # Miscellaneous
    "int": ["Int_stats_misc", "Int"], "tklw": ["TklW_stats_misc", "TklW"],
    "fls": ["Fls"], "fld": ["Fld_stats_misc", "Fld"], "off": ["Off_stats_misc", "Off"],
    "crs": ["Crs_stats_misc", "Crs"], "og": ["OG"], "ong": ["onG"], "onga": ["onGA"],
    # Goalkeeping
    "gk_mp": ["MP_stats_keeper"], "gk_min": ["Min_stats_keeper"], "ga": ["GA"], "sota": ["SoTA"],
    "saves": ["Saves"], "cs": ["CS"], "w": ["W"], "d": ["D"], "l": ["L"],
    "pka": ["PKA"], "pksv": ["PKsv"],
    # Only in the full file (so far 2024/25)
    "xg": ["xG"], "npxg": ["npxG"], "xag": ["xAG"],
    "prgc": ["PrgC"], "prgp": ["PrgP"], "prgr": ["PrgR"],
    "cmp": ["Cmp"], "att": ["Att"], "kp": ["KP"], "ppa": ["PPA"],
    "sca": ["SCA"], "gca": ["GCA"],
    "tkl": ["Tkl"], "blocks": ["Blocks_stats_defense"], "clr": ["Clr"], "err": ["Err"],
    "succ": ["Succ"], "to_att": ["Att_stats_possession"], "touches": ["Touches"],
    "recov": ["Recov"], "aer_won": ["Won"], "aer_lost": ["Lost_stats_misc"],
    "psxg": ["PSxG"], "stp": ["Stp"], "opp": ["Opp"],
}
GK_FIELDS = {"gk_mp", "gk_min", "ga", "sota", "saves", "cs", "w", "d", "l", "pka", "pksv", "psxg", "stp", "opp"}
TEXT_FIELDS = ["season", "player", "nation", "pos", "squad", "comp", "age", "born"]
FIELDS = TEXT_FIELDS + list(NUM_FIELDS)


def num(value):
    value = (value or "").strip().replace(",", "")
    if value == "":
        return None
    try:
        f = float(value)
    except ValueError:
        return None
    return int(f) if f.is_integer() else round(f, 2)


def strip_prefix(value):
    # "eng Premier League" -> "Premier League", "de GER" -> "GER"
    return re.sub(r"^[a-z]{2,3}\s+", "", (value or "").strip())


def season_rows(path):
    y1, y2 = re.search(r"(\d{4})_(\d{4})", path.name).groups()
    season = f"{y1}/{y2[2:]}"
    with path.open(encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        header = set(reader.fieldnames)
        columns = {k: next((c for c in cands if c in header), None) for k, cands in NUM_FIELDS.items()}
        for raw in reader:
            if not raw.get("Player"):
                continue
            row = {
                "season": season,
                "player": raw["Player"].strip(),
                "nation": strip_prefix(raw.get("Nation")),
                "pos": (raw.get("Pos") or "").strip(),
                "squad": (raw.get("Squad") or "").strip(),
                "comp": strip_prefix(raw.get("Comp")),
                "age": num((raw.get("Age") or "").split("-")[0]),
                "born": num(raw.get("Born")),
            }
            is_gk = row["pos"].startswith("GK")
            for key, col in columns.items():
                value = num(raw.get(col)) if col else None
                if key in GK_FIELDS and not is_gk:
                    value = None
                row[key] = value
            yield row


def merge(rows):
    """Combines several rows of one player in the same season (mid-season transfer)."""
    if len(rows) == 1:
        return rows[0]
    rows = sorted(rows, key=lambda r: r["min"] or 0, reverse=True)
    out = dict(rows[0])
    for key in NUM_FIELDS:
        values = [r[key] for r in rows if r[key] is not None]
        out[key] = round(sum(values), 2) if values else None
    for key in ("squad", "comp"):
        out[key] = " / ".join(dict.fromkeys(r[key] for r in rows if r[key]))
    return out


def build():
    files = sorted(RAW_DIR.glob("players_data-*.csv"))
    files = [f for f in files if "light" not in f.name]
    if not files:
        sys.exit(f"No CSV files found in {RAW_DIR}.")
    groups = defaultdict(list)
    available = {}
    for f in files:
        print(f"Processing {f.name} …")
        rows = list(season_rows(f))
        season = rows[0]["season"]
        available[season] = sorted(k for k in NUM_FIELDS if any(r[k] is not None for r in rows))
        for r in rows:
            groups[(r["season"], r["player"], r["born"], r["nation"])].append(r)
    merged = sorted((merge(g) for g in groups.values()), key=lambda r: (r["season"], r["player"]))
    write_players(merged, available, datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    return merged


def load_js(path):
    """The data of a generated file: "window.X = {...};" or "(window.X = window.X || {})["2024/25"] = {...};"."""
    text = path.read_text(encoding="utf-8")
    return json.loads(text[text.index('= {"') + 2:].strip().rstrip(";"))


def read_players():
    """The player data as it is in data/ now: (meta, {season: [row dict with "id"]}); ({}, {}) if there is none."""
    if not OUT_FILE.exists():
        return {}, {}
    meta = load_js(OUT_FILE)
    out = {}
    for season, rel in meta.get("files", {}).items():
        path = ROOT / rel
        if not path.exists():
            continue
        payload = load_js(path)
        lookups, fields = payload["lookups"], payload["fields"]
        rows = []
        for arr in payload["rows"]:
            r = {k: (arr[i] if i < len(arr) else None) for i, k in enumerate(fields)}
            for k, values in lookups.items():
                if r.get(k) is not None:
                    r[k] = values[r[k]]
            r["id"] = player_id(r)
            rows.append(r)
        out[season] = rows
    return meta, out


def player_id(r):
    """Same id as in the app: name and year of birth."""
    return f"{r['player']}|{r['born'] if r['born'] is not None else ''}"


# Text columns stored as an index into a per-season lookup list (they repeat a lot).
DICT_FIELDS = ["nation", "pos", "squad", "comp"]


def season_file(season):
    return f"data/players-{season.replace('/', '-')}.js"


def write_players(merged, available, generated):
    """Writes a small index (data/players.js) plus one compact file per season.

    Per season only the columns that exist in that season are stored, repeated text is
    replaced by an index into a lookup list, goalkeeper columns come last and trailing
    nulls are cut off (outfield players have none of the goalkeeper stats).
    The app loads the newest season first and the others afterwards.
    """
    seasons = sorted(available)
    header = "// Generated by scripts/update_data.py – do not edit by hand.\n" + PLAYER_NOTICE
    for old in OUT_FILE.parent.glob("players-*.js"):
        old.unlink()
    total = 0
    for season in seasons:
        rows = [r for r in merged if r["season"] == season]
        avail = set(available[season])
        num_fields = [k for k in NUM_FIELDS if k in avail and k not in GK_FIELDS] + \
                     [k for k in NUM_FIELDS if k in avail and k in GK_FIELDS]
        fields = [k for k in TEXT_FIELDS if k != "season"] + num_fields
        lookups = {k: sorted({r[k] or "" for r in rows}) for k in DICT_FIELDS}
        index = {k: {v: i for i, v in enumerate(vals)} for k, vals in lookups.items()}
        out_rows = []
        for r in rows:
            row = [index[k][r[k] or ""] if k in index else r[k] for k in fields]
            while row and row[-1] is None:
                row.pop()
            out_rows.append(row)
        payload = {"season": season, "fields": fields, "lookups": lookups, "rows": out_rows}
        path = ROOT / season_file(season)
        path.write_text(header + "(window.PLAYER_SEASONS = window.PLAYER_SEASONS || {})[" + json.dumps(season) + "] = "
                        + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
        total += path.stat().st_size
        print(f"{season}: {len(rows)} players -> {path.relative_to(ROOT)} ({path.stat().st_size / 1e3:.0f} kB)")
    meta = {
        "generated": generated,
        "source": f"https://www.kaggle.com/datasets/{OWNER}",
        "seasons": seasons,
        "available": available,
        "files": {s: season_file(s) for s in seasons},
    }
    OUT_FILE.write_text(header + "window.PLAYER_DATA = " + json.dumps(meta, ensure_ascii=False, separators=(",", ":"))
                        + ";\n", encoding="utf-8")
    print(f"{len(merged)} player seasons, {total / 1e6:.2f} MB in total")

# ---------------------------------------------------------------- Name matching (used by update_cups.py)

TRANSLIT = str.maketrans({"đ": "d", "Đ": "d", "ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "ß": "ss", "ł": "l", "Ł": "l",
                          "ı": "i", "þ": "th", "ð": "d", "œ": "oe"})


def name_tokens(name):
    s = unicodedata.normalize("NFKD", (name or "").translate(TRANSLIT)).encode("ascii", "ignore").decode().lower()
    return [t for t in re.split(r"[^a-z]+", s) if t]


# ---------------------------------------------------------------- Club results


# football-data.org competition codes: the five leagues + Champions League
MATCH_COMPS = {"PL": "Premier League", "PD": "La Liga", "BL1": "Bundesliga", "SA": "Serie A",
               "FL1": "Ligue 1", "CL": "Champions League"}
LEAGUE_CODES = {"Premier League": "PL", "La Liga": "PD", "Bundesliga": "BL1", "Serie A": "SA", "Ligue 1": "FL1"}
# FBref club name -> football-data.org short name, where they differ
CLUB_ALIASES = {
    "Bayern Munich": "Bayern", "Gladbach": "M'gladbach", "Köln": "1. FC Köln", "Mainz 05": "Mainz",
    "Paderborn 07": "SC Paderborn", "Schalke 04": "Schalke", "Werder Bremen": "Bremen",
    "Hamburger SV": "HSV", "Atlético Madrid": "Atleti", "Barcelona": "Barça", "Celta Vigo": "Celta",
    "Dep. A Coruña": "Deportivo", "Racing Sant": "Santander", "Sevilla": "Sevilla FC",
    "Angers": "Angers SCO", "Lens": "RC Lens", "Lyon": "Olympique Lyon", "Paris SG": "PSG",
    "Rennes": "Stade Rennais", "Brighton": "Brighton Hove", "Manchester City": "Man City",
    "Manchester Utd": "Man United", "Como": "Como 1907", "Venezia": "Venezia FC",
}
DONE = {"FINISHED", "AWARDED"}
UPCOMING = {"SCHEDULED", "TIMED"}


def num_or_none(v):
    return None if v is None or v != v else int(v)  # v != v catches NaN


def build_matches(player_rows):
    if not MATCH_RAW.exists():
        print(f"Skipping club results: {MATCH_RAW.relative_to(ROOT)} not found.")
        return
    import pyarrow.parquet as pq  # only needed for the match data

    season = max(r["season"] for r in player_rows)
    start_year = int(season[:4])
    clubs = {}  # FBref club -> league
    for r in player_rows:
        if r["season"] == season:
            comps = r["comp"].split(" / ")
            for i, club in enumerate(r["squad"].split(" / ")):
                clubs[club] = comps[min(i, len(comps) - 1)]

    cols = ["id", "utcDate", "status", "lastUpdated", "stage", "competition.code", "source_season",
            "homeTeam.id", "homeTeam.name", "homeTeam.shortName", "awayTeam.id", "awayTeam.name",
            "awayTeam.shortName", "score.winner", "score.fullTime.home", "score.fullTime.away",
            "score.penalties.home", "score.penalties.away"]
    latest = {}
    for m in pq.read_table(MATCH_RAW, columns=cols).to_pylist():
        if m["source_season"] != start_year or m["competition.code"] not in MATCH_COMPS:
            continue
        if m["id"] not in latest or (m["lastUpdated"] or "") > (latest[m["id"]]["lastUpdated"] or ""):
            latest[m["id"]] = m  # the file holds several snapshots per match
    matches = sorted(latest.values(), key=lambda m: m["utcDate"])

    # football-data team id for every FBref club (matched within its own league)
    team_ids, display = {}, {}
    for m in matches:
        for side in ("homeTeam", "awayTeam"):
            display[m[f"{side}.id"]] = m[f"{side}.shortName"] or m[f"{side}.name"]
    for club, league in clubs.items():
        want = CLUB_ALIASES.get(club, club)
        for m in matches:
            if m["competition.code"] != LEAGUE_CODES.get(league):
                continue
            for side in ("homeTeam", "awayTeam"):
                if want in (m[f"{side}.shortName"], m[f"{side}.name"]):
                    team_ids[club] = m[f"{side}.id"]
            if club in team_ids:
                break
    missing = sorted(set(clubs) - set(team_ids))
    if missing:
        print("WARNING: no match data for these clubs (add them to CLUB_ALIASES):", ", ".join(missing))
    for club, tid in team_ids.items():
        display[tid] = club  # show opponents under the same names as the player data

    out = {}
    for club, tid in sorted(team_ids.items()):
        played, upcoming = [], []
        for m in matches:
            home = m["homeTeam.id"] == tid
            if not home and m["awayTeam.id"] != tid:
                continue
            entry = {
                "date": m["utcDate"], "comp": MATCH_COMPS[m["competition.code"]],
                "opp": display.get(m["awayTeam.id" if home else "homeTeam.id"]), "home": home,
            }
            if m["status"] in DONE:
                gh, ga = num_or_none(m["score.fullTime.home"]), num_or_none(m["score.fullTime.away"])
                if gh is None or ga is None:
                    continue
                entry["gf"], entry["ga"] = (gh, ga) if home else (ga, gh)
                ph, pa = num_or_none(m["score.penalties.home"]), num_or_none(m["score.penalties.away"])
                if ph is not None and pa is not None:
                    entry["pens"] = [ph, pa] if home else [pa, ph]
                winner = m["score.winner"]
                entry["res"] = "D" if winner == "DRAW" else "W" if (winner == "HOME_TEAM") == home else "L"
                played.append(entry)
            elif m["status"] in UPCOMING:
                upcoming.append(entry)
        out[club] = {"last": played[-8:][::-1], "next": upcoming[:3]}

    done_dates = [m["utcDate"] for m in matches if m["status"] in DONE]
    payload = {
        "season": season,
        "updated": max(done_dates) if done_dates else None,
        "source": f"https://www.kaggle.com/datasets/{MATCH_DATASET}",
        "clubs": out,
    }
    js = "// Generated by scripts/update_data.py – do not edit by hand.\n" + MATCH_NOTICE
    js += "window.MATCH_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
    MATCH_FILE.write_text(js, encoding="utf-8")
    print(f"Results for {len(out)} clubs ({season}) -> {MATCH_FILE.relative_to(ROOT)} "
          f"({MATCH_FILE.stat().st_size / 1e3:.0f} kB)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--offline", action="store_true", help="do not download, only build from data/raw/")
    args = ap.parse_args()
    if not args.offline:
        download_all()
    build_matches(build())


if __name__ == "__main__":
    main()
