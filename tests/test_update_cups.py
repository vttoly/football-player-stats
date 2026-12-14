"""Tests for scripts/update_cups.py: matching Transfermarkt players to ours (cups, positions, market values) and
the position and profile files. Small made-up data, no network access."""

import csv
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from helpers import row

import update_cups as uc


def people(**players):
    """Transfermarkt players as build() reads them from players.csv: id -> fields."""
    base = {"role": None, "league": None, "height": None, "foot": None, "contract": None, "peak": None}
    return {pid: base | p for pid, p in players.items()}


class Match(unittest.TestCase):
    def setUp(self):
        self.rows = [
            row("Peque Fernández", 2002, comp="La Liga", minutes=1500),
            row("Alisson", 1992, comp="Premier League", minutes=2700),
            row("Yehor Yarmoliuk", 2004, comp="Premier League", minutes=1100),
            row("Harry Kane", 1993, comp="Bundesliga", minutes=2950),
            row("Danilo", 1991, comp="Serie A", minutes=800),
            row("Danilo", 1991, comp="Ligue 1", minutes=700),
        ]
        self.by_name, self.by_last = uc.index_rows(self.rows)

    def match(self, name, born, leagues):
        r = uc.match(uc.name_tokens(name), born, leagues, self.by_name, self.by_last)
        return r["player"] if r else None

    def test_tm_season(self):
        self.assertEqual(uc.tm_season("2024"), "2024/25")
        self.assertEqual(uc.tm_season(2009), "2009/10")

    def test_exact_name_year_and_league(self):
        self.assertEqual(self.match("Harry Kane", 1993, {"Bundesliga": 100}), "Harry Kane")

    def test_league_must_agree(self):
        # a namesake who played in another league (e.g. only in the Europa League) must not match
        self.assertIsNone(self.match("Harry Kane", 1993, {}))
        self.assertIsNone(self.match("Harry Kane", 1993, {"Premier League": 2950}))

    def test_year_of_birth_must_agree(self):
        self.assertIsNone(self.match("Harry Kane", 1994, {"Bundesliga": 2950}))

    def test_namesakes_in_one_league_are_told_apart_by_league(self):
        self.assertEqual(self.match("Danilo", 1991, {"Ligue 1": 700}), "Danilo")
        r = uc.match(["danilo"], 1991, {"Ligue 1": 700}, self.by_name, self.by_last)
        self.assertEqual(r["comp"], "Ligue 1")

    def test_shared_surname_needs_close_minutes(self):
        # the bug this guards against: Peque Fernández's stats went to Roberto Fernández (same surname, year, league)
        self.assertIsNone(self.match("Roberto Fernández", 2002, {"La Liga": 150}))
        self.assertEqual(self.match("Roberto Fernández", 2002, {"La Liga": 1450}), "Peque Fernández")

    def test_shared_name_part(self):
        self.assertEqual(self.match("Alisson Becker", 1992, {"Premier League": 2680}), "Alisson")
        self.assertIsNone(self.match("Alisson Becker", 1992, {"Premier League": 900}))

    def test_spelling_variant(self):
        self.assertEqual(self.match("Yegor Yarmolyuk", 2004, {"Premier League": 1120}), "Yehor Yarmoliuk")

    def test_no_name(self):
        self.assertIsNone(uc.match([], 2000, {"La Liga": 90}, self.by_name, self.by_last))


class OutputFiles(unittest.TestCase):
    """write_positions and write_profiles on a tiny Transfermarkt extract."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "tm").mkdir()
        for name, value in {"TM_DIR": root / "tm", "POS_OUT": root / "positions.js",
                            "PROFILE_OUT": root / "profiles.js", "ROOT": root}.items():
            p = mock.patch.object(uc, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.root = root
        quiet = mock.patch("builtins.print")
        quiet.start()
        self.addCleanup(quiet.stop)

        self.ours = {
            "2024/25": [row("Harry Kane", 1993, comp="Bundesliga", minutes=2400, season="2024/25"),
                        row("Old Player", 1985, comp="Serie A", minutes=1000, season="2024/25")],
            "2025/26": [row("Harry Kane", 1993, comp="Bundesliga", minutes=2950),
                        row("Kim Min-jae", 1996, comp="Bundesliga", minutes=1800)],
            "2026/27": [row("Harry Kane", 1993, comp="Bundesliga", minutes=700, season="2026/27"),
                        row("New Signing", 2004, comp="Premier League", minutes=500, season="2026/27")],
        }
        self.people = people(
            **{"1": {"name": "Harry Kane", "born": 1993, "role": "CF", "league": "Bundesliga", "height": 188,
                     "foot": "right", "contract": "2027-06-30", "peak": 150_000_000},
               "2": {"name": "Min-jae Kim", "born": 1996, "role": "CB", "league": "Bundesliga",
                     "contract": "2026-06-30"},                            # ran out at the last update: left out
               "3": {"name": "Old Player", "born": 1985, "role": "DM", "league": None},
               "4": {"name": "New Signing", "born": 2004, "role": "LW", "league": "Eredivisie"}})  # moved after update
        self.league_min = {("1", "2024/25"): {"Bundesliga": 2400}, ("1", "2025/26"): {"Bundesliga": 2950},
                           ("2", "2025/26"): {"Bundesliga": 1790}, ("3", "2024/25"): {"Serie A": 990}}
        with (self.root / "tm" / "player_valuations.csv").open("w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["player_id", "date", "market_value_in_eur"])
            w.writerows([["1", "2024-12-10", "100000000"], ["1", "2025-06-01", "75000000"],
                         ["1", "2026-05-20", "60000000"],
                         ["2", "2026-06-11", "20000000"],
                         ["3", "2023-02-01", "1000000"],     # too old for 2024/25
                         ["4", "2026-01-15", "8000000"]])

    def tearDown(self):
        self.tmp.cleanup()

    def load(self, path):
        text = path.read_text(encoding="utf-8")
        return json.loads(text[text.index("= {") + 2:].strip().rstrip(";"))

    def test_positions_and_profiles(self):
        found = uc.write_positions(self.ours, self.people, self.league_min)
        self.assertEqual(found, {"Harry Kane|1993": "1", "Kim Min-jae|1996": "2", "Old Player|1985": "3",
                                 "New Signing|2004": "4"})
        pos = self.load(uc.POS_OUT)
        self.assertEqual(pos["players"], {"Harry Kane|1993": "CF", "Kim Min-jae|1996": "CB", "Old Player|1985": "DM",
                                          "New Signing|2004": "LW"})
        self.assertEqual(pos["roles"]["CF"], "Centre-Forward")

        uc.write_profiles(self.ours, self.people, found)
        prof = self.load(uc.PROFILE_OUT)
        self.assertEqual(prof["asOf"], "2026-06-11")
        self.assertEqual(prof["seasons"], ["2024/25", "2025/26", "2026/27"])
        p = prof["players"]
        # height, foot, contract, peak (k€), then per season value (k€) and date (YYMM)
        self.assertEqual(p["Harry Kane|1993"], [188, "R", "2027-06-30", 150000, 75000, 2506, 60000, 2605, 60000, 2605])
        self.assertEqual(p["Kim Min-jae|1996"], [None, None, None, None, None, None, 20000, 2606],
                         "a contract that ran out is left out; trailing empty seasons are cut")
        self.assertNotIn("Old Player|1985", p, "a valuation older than the season's year is not used")
        self.assertEqual(p["New Signing|2004"], [None, None, None, None, None, None, None, None, 8000, 2601])


if __name__ == "__main__":
    unittest.main()
