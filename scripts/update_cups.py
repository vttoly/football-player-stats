#!/usr/bin/env python3
"""Builds data/cups.js: cup stats per player and season, for the players in data/players-*.js –
domestic cups, Champions League and Europa League.

Source: Kaggle dataset "Football Data from Transfermarkt" by davidcariboo (CC0), one row per player
and game. Domestic cups covered: DFB-Pokal, Copa del Rey, FA Cup, Coppa Italia – the dataset has neither
the Coupe de France nor the EFL Cup. Champions League and Europa League: league/group phase and knockout
rounds (qualifying left out). Its updates are paused (games up to July 2026), so there is no data for
2026/27 and later, and the 2025/26 finals are missing.

It also writes data/positions.js: each player's detailed position on Transfermarkt (centre-back,
left winger …), which the app uses for finer comparison groups. Transfermarkt keeps one position per
player (as of the dataset's last update), not one per season.

And data/profiles.js: height, stronger foot, contract end and peak market value per player, plus the market
value per season (the last valuation up to the season's end; valuations end with the dataset's last update).

Run it after scripts/update_data.py (it reads the player files that script writes). It only adds
data/cups.js, data/positions.js and data/profiles.js and leaves the player files untouched.

Usage:
    python3 scripts/update_cups.py              # download + build
    python3 scripts/update_cups.py --offline    # only build from the CSVs already in data/raw/transfermarkt/
"""
import argparse
import csv
import json
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from difflib import SequenceMatcher
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from update_data import API, ROOT, RAW_DIR, TRANSFERMARKT_NOTICE, fetch, name_tokens, read_players  # noqa: E402

DATASET = "davidcariboo/player-scores"
TM_DIR = RAW_DIR / "transfermarkt"
OUT = ROOT / "data" / "cups.js"
POS_OUT = ROOT / "data" / "positions.js"
PROFILE_OUT = ROOT / "data" / "profiles.js"
# Transfermarkt sub-position -> code used in the app
ROLES = {
    "Goalkeeper": "GK", "Centre-Back": "CB", "Left-Back": "LB", "Right-Back": "RB",
    "Defensive Midfield": "DM", "Central Midfield": "CM", "Attacking Midfield": "AM",
    "Left Midfield": "LM", "Right Midfield": "RM", "Left Winger": "LW", "Right Winger": "RW",
    "Second Striker": "SS", "Centre-Forward": "CF",
}
# Groups of competitions, each counted separately in the app: Transfermarkt competition id -> name shown
GROUPS = {
    "cup": {"DFB": "DFB-Pokal", "CDR": "Copa del Rey", "FAC": "FA Cup", "CIT": "Coppa Italia"},
    "cl": {"CL": "Champions League"},
    "el": {"EL": "Europa League"},
}
GROUP_OF = {comp: g for g, comps in GROUPS.items() for comp in comps}
# Transfermarkt league id -> league name in our data (used to match players)
LEAGUES = {"GB1": "Premier League", "ES1": "La Liga", "L1": "Bundesliga", "IT1": "Serie A", "FR1": "Ligue 1"}
# Stored per player and group: competitions played, matches, minutes, goals, assists, yellow cards, red cards
FIELDS = ["mp", "min", "gls", "ast", "crdy", "crdr"]
csv.field_size_limit(10**7)


def download():
    TM_DIR.mkdir(parents=True, exist_ok=True)
    for name in ["games.csv", "appearances.csv", "players.csv", "player_valuations.csv"]:
        print(f"Downloading {DATASET}/{name} …")
        blob = fetch(f"{API}/datasets/download/{DATASET}/{name}")
        if blob[:2] == b"PK":  # sometimes served as a ZIP
            import io
            import zipfile
            with zipfile.ZipFile(io.BytesIO(blob)) as z:
                blob = z.read(z.namelist()[0])
        (TM_DIR / name).write_bytes(blob)


def read_csv(name):
    path = TM_DIR / name
    if not path.exists():
        sys.exit(f"{path} is missing – run without --offline first.")
    with path.open(encoding="utf-8") as fh:
        yield from csv.DictReader(fh)


def tm_season(year):
    """Transfermarkt season "2024" -> "2024/25"."""
    y = int(year)
    return f"{y}/{str(y + 1)[2:]}"


def build():
    meta, ours = read_players()
    if not ours:
        sys.exit("No player data in data/ – run scripts/update_data.py first.")
    games = {}
    for g in read_csv("games.csv"):
        if g["competition_id"] in GROUP_OF or g["competition_id"] in LEAGUES:
            season = tm_season(g["season"])
            if season in ours:
                games[g["game_id"]] = (g["competition_id"], season, g["date"])

    # Per Transfermarkt player and season: league minutes (for matching) and totals per group
    league_min = defaultdict(lambda: defaultdict(int))     # (pid, season) -> {league: minutes}
    totals = defaultdict(dict)                              # (pid, season) -> {group: totals}
    last = defaultdict(dict)                                # season -> {group: date of the last game with data}
    for a in read_csv("appearances.csv"):
        g = games.get(a["game_id"])
        if not g:
            continue
        comp, season, date = g
        key = (a["player_id"], season)
        minutes = int(a["minutes_played"] or 0)
        if comp in LEAGUES:
            league_min[key][LEAGUES[comp]] += minutes
            continue
        group = GROUP_OF[comp]
        t = totals[key].setdefault(group, {"comps": set(), **{f: 0 for f in FIELDS}})
        t["comps"].add(GROUPS[group][comp])
        t["mp"] += 1
        t["min"] += minutes
        t["gls"] += int(a["goals"] or 0)
        t["ast"] += int(a["assists"] or 0)
        t["crdy"] += int(a["yellow_cards"] or 0)
        t["crdr"] += int(a["red_cards"] or 0)
        last[season][group] = max(last[season].get(group, ""), date)

    people = {}
    for p in read_csv("players.csv"):
        dob = p["date_of_birth"] or ""
        people[p["player_id"]] = {
            "name": p["name"], "born": int(dob[:4]) if dob[:4].isdigit() else None,
            "role": ROLES.get(p["sub_position"]), "league": LEAGUES.get(p["current_club_domestic_competition_id"]),
            "height": int(p["height_in_cm"]) if (p["height_in_cm"] or "").isdigit() else None,
            "foot": p["foot"] if p["foot"] in ("right", "left", "both") else None,
            "contract": (p["contract_expiration_date"] or "")[:10] or None,
            "peak": int(float(p["highest_market_value_in_eur"])) if p["highest_market_value_in_eur"] else None,
        }

    found = write_positions(ours, people, league_min)
    write_profiles(ours, people, found)

    out_seasons = {}
    for season in sorted(last):
        by_name, by_last = index_rows(ours[season])
        matched, unmatched = {}, []
        for (pid, s), groups in totals.items():
            if s != season:
                continue
            person = people.get(pid) or {}
            toks = name_tokens(person.get("name"))
            leagues = league_min.get((pid, season), {})
            r = match(toks, person.get("born"), leagues, by_name, by_last)
            if r is None:
                if leagues:  # played in a top 5 league that season, so should be in our data
                    unmatched.append(person.get("name") or pid)
                continue
            if r["id"] in matched:  # two Transfermarkt players for one of ours: keep the first
                continue
            matched[r["id"]] = groups
        out_seasons[season] = {
            group: {
                "through": through,
                "rows": {pid: [" / ".join(sorted(g[group]["comps"]))] + [g[group][f] for f in FIELDS]
                         for pid, g in sorted(matched.items()) if group in g},
            }
            for group, through in sorted(last[season].items(), key=lambda x: list(GROUPS).index(x[0]))
        }
        counts = ", ".join(f"{g} {len(v['rows'])} (up to {v['through']})" for g, v in out_seasons[season].items())
        print(f"{season}: players with stats – {counts}"
              + (f"; not matched: {len(unmatched)} ({', '.join(sorted(unmatched)[:10])}{' …' if len(unmatched) > 10 else ''})"
                 if unmatched else ""))

    payload = {
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "source": f"https://www.kaggle.com/datasets/{DATASET}",
        "groups": {g: list(comps.values()) for g, comps in GROUPS.items()},
        "fields": ["comps"] + FIELDS,
        "seasons": out_seasons,
    }
    OUT.write_text("// Generated by scripts/update_cups.py – do not edit by hand.\n" + TRANSFERMARKT_NOTICE +
                   "window.CUP_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
                   encoding="utf-8")
    print(f"-> {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1e3:.0f} kB)")


def index_rows(rows):
    """Our rows of one season by full name and by surname (each with the year of birth)."""
    by_name, by_last = defaultdict(list), defaultdict(list)
    for r in rows:
        toks = name_tokens(r["player"])
        if toks:
            by_name[(" ".join(toks), r["born"])].append(r)
            by_last[(toks[-1], r["born"])].append(r)
    return by_name, by_last


def write_positions(ours, people, league_min):
    """data/positions.js: our player id -> Transfermarkt position code, for every player that can be matched.

    First through the seasons Transfermarkt has league games for (name, year of birth, league and minutes, as for
    the cup stats); players only in later seasons by full name, year of birth and the league of their current club."""
    found = {}                                               # our id -> Transfermarkt id
    for season, rows in sorted(ours.items()):
        by_name, by_last = index_rows(rows)
        for (pid, s), leagues in league_min.items():
            if s != season or pid not in people:
                continue
            r = match(name_tokens(people[pid]["name"]), people[pid]["born"], leagues, by_name, by_last)
            if r is not None:
                found.setdefault(r["id"], pid)
    taken = set(found.values())
    missing = {r["id"]: r for rows in ours.values() for r in rows if r["id"] not in found}
    by_key = defaultdict(list)
    for r in missing.values():
        by_key[(" ".join(name_tokens(r["player"])), r["born"])].append(r)
    for pid, p in people.items():
        if pid in taken or not p["league"]:
            continue
        hits = [r for r in by_key.get((" ".join(name_tokens(p["name"])), p["born"]), [])
                if p["league"] in (r["comp"] or "").split(" / ") and r["id"] not in found]
        if len(hits) == 1:
            found[hits[0]["id"]] = pid
    # Summer transfers into a top 5 league after the dataset's last update: Transfermarkt still has the old club.
    # Then only an exact name and year of birth that exist once on each side.
    taken = set(found.values())
    tm_key = defaultdict(list)
    for pid, p in people.items():
        tm_key[(" ".join(name_tokens(p["name"])), p["born"])].append(pid)
    for key, rs in by_key.items():
        rs = [r for r in rs if r["id"] not in found]
        pids = tm_key.get(key, [])
        if len({r["id"] for r in rs}) == 1 and len(pids) == 1 and pids[0] not in taken and key[1] is not None:
            found[rs[0]["id"]] = pids[0]
    roles = {i: people[pid]["role"] for i, pid in sorted(found.items()) if people[pid]["role"]}
    total = len({r["id"] for rows in ours.values() for r in rows})
    print(f"Positions: {len(roles)} of {total} players ({len(roles) / total:.1%})")
    for season, rows in sorted(ours.items()):
        miss = [r for r in rows if r["id"] not in roles]
        print(f"  {season}: {len(rows) - len(miss)} of {len(rows)} with a position"
              + (f"; e.g. without: {', '.join(r['player'] for r in sorted(miss, key=lambda r: -(r['min'] or 0))[:8])}" if miss else ""))
    payload = {
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "source": f"https://www.kaggle.com/datasets/{DATASET}",
        "roles": {code: name for name, code in ROLES.items()},
        "players": roles,
    }
    POS_OUT.write_text("// Generated by scripts/update_cups.py – do not edit by hand.\n" + TRANSFERMARKT_NOTICE +
                       "window.POSITION_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
                       encoding="utf-8")
    print(f"-> {POS_OUT.relative_to(ROOT)} ({POS_OUT.stat().st_size / 1e3:.0f} kB)")
    return found


def write_profiles(ours, people, found):
    """data/profiles.js: height, stronger foot, contract end and peak market value per player, and the market value
    per season: the last valuation up to the end of the season (30 June), if it is from that calendar year or later
    (an older one says little about the player that season). Players are matched as for the positions."""
    wanted = set(found.values())
    vals = defaultdict(list)                                 # Transfermarkt id -> [(date, euros)]
    for v in read_csv("player_valuations.csv"):
        if v["player_id"] in wanted and v["market_value_in_eur"]:
            vals[v["player_id"]].append((v["date"][:10], int(float(v["market_value_in_eur"]))))
    as_of = max((d for vs in vals.values() for d, _ in vs), default=None)

    stale = (date.fromisoformat(as_of) + timedelta(days=60)).isoformat() if as_of else None
    season_list = sorted(ours)
    rows_by_id = {s: {r["id"]: r for r in rows} for s, rows in ours.items()}
    players, counts = {}, defaultdict(int)
    for oid, pid in sorted(found.items()):
        p = people[pid]
        # A contract ending before or shortly after the last update is out of date (extended, transfer): leave it out
        contract = p["contract"] if p["contract"] and (not as_of or p["contract"] >= stale) else None
        row = [p["height"], (p["foot"] or "")[:1].upper() or None, contract, round(p["peak"] / 1e3) if p["peak"] else None]
        for season in season_list:
            value = when = None
            if oid in rows_by_id[season]:
                y1 = int(season[:4])
                hist = [x for x in vals.get(pid, []) if x[0] <= f"{y1 + 1}-06-30"]
                if hist and max(hist)[0] >= f"{y1}-01-01":
                    d, euros = max(hist)
                    value, when = round(euros / 1e3), int(d[2:4] + d[5:7])
                    counts[season] += 1
            row += [value, when]
        while row and row[-1] is None:
            row.pop()
        if row:
            players[oid] = row
    for season in season_list:
        print(f"  {season}: market value for {counts[season]} of {len(ours[season])} players")
    print(f"Profiles (height, foot, contract, peak value): {len(players)} players; valuations up to {as_of}")
    payload = {
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "source": f"https://www.kaggle.com/datasets/{DATASET}",
        "asOf": as_of,
        # per player: height (cm), foot (R/L/B), contract end, peak value (thousand euros), then per season
        # (in "seasons" order) the market value (thousand euros) and the date of that valuation (YYMM)
        "fields": ["height", "foot", "contract", "peak"],
        "seasons": season_list,
        "players": players,
    }
    PROFILE_OUT.write_text("// Generated by scripts/update_cups.py – do not edit by hand.\n" + TRANSFERMARKT_NOTICE +
                           "window.PROFILE_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
                           encoding="utf-8")
    print(f"-> {PROFILE_OUT.relative_to(ROOT)} ({PROFILE_OUT.stat().st_size / 1e3:.0f} kB)")


def match(toks, born, leagues, by_name, by_last):
    """Our row for a Transfermarkt player: same name, year of birth and league, else same surname instead of the
    full name, else a shared name part or a similar surname plus minutes. The league must always agree: our data
    only has top 5 league players, and a namesake from another league (e.g. in the Europa League) must not match."""
    if not toks:
        return None
    in_league = lambda r: any(l in leagues for l in (r["comp"] or "").split(" / "))  # noqa: E731
    hits = [r for r in by_name.get((" ".join(toks), born), []) if in_league(r)]
    if len(hits) == 1:
        return hits[0]
    # The fallbacks also need minutes in that league close to ours: a surname and a year of birth alone can be
    # shared ("Roberto Fernández" / "Peque Fernández", both 2002, both La Liga)
    total = sum(leagues.values())
    close = lambda r: in_league(r) and abs((r["min"] or 0) - total) <= max(90, 0.15 * total)  # noqa: E731
    hits = [r for r in by_last.get((toks[-1], born), []) if close(r)]
    if len(hits) == 1:
        return hits[0]
    # e.g. "Vinicius Junior" vs. "Vinícius Júnior", or a nickname: any shared name part
    same_year = [r for key, rs in by_last.items() if key[1] == born for r in rs]
    hits = [r for r in same_year if set(toks) & set(name_tokens(r["player"])) and close(r)]
    if len(hits) == 1:
        return hits[0]
    # spelling variants ("Ndicka" / "N'Dicka", "Yarmolyuk" / "Yarmoliuk"): similar surname, same league and minutes
    hits = [r for r in same_year if close(r) and name_tokens(r["player"])
            and SequenceMatcher(None, toks[-1], "".join(name_tokens(r["player"])[1:]) or name_tokens(r["player"])[-1]).ratio() >= 0.8]
    return hits[0] if len(hits) == 1 else None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--offline", action="store_true", help="do not download, only build from data/raw/transfermarkt/")
    if not ap.parse_args().offline:
        download()
    build()


if __name__ == "__main__":
    main()
