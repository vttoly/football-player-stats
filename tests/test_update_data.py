"""Tests for scripts/update_data.py: parsing the Kaggle CSVs, merging transfers, and the compact data files. No network access: everything runs on small made-up data."""

import csv
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import helpers  # noqa: F401 – makes the scripts importable

import update_data as ud


class Parsing(unittest.TestCase):
    def test_num(self):
        self.assertEqual(ud.num("1,234"), 1234)
        self.assertEqual(ud.num(" 2.0 "), 2)
        self.assertIsInstance(ud.num("2.0"), int)
        self.assertEqual(ud.num("1.456"), 1.46)
        self.assertIsNone(ud.num(""))
        self.assertIsNone(ud.num(None))
        self.assertIsNone(ud.num("n/a"))

    def test_strip_prefix(self):
        self.assertEqual(ud.strip_prefix("eng Premier League"), "Premier League")
        self.assertEqual(ud.strip_prefix("de GER"), "GER")
        self.assertEqual(ud.strip_prefix("La Liga"), "La Liga")
        self.assertEqual(ud.strip_prefix(None), "")

    def test_name_tokens(self):
        self.assertEqual(ud.name_tokens("Vinícius Júnior"), ["vinicius", "junior"])
        self.assertEqual(ud.name_tokens("Martin Ødegaard"), ["martin", "odegaard"])
        self.assertEqual(ud.name_tokens("Filip Đuričić"), ["filip", "duricic"])
        self.assertEqual(ud.name_tokens("Kim Min-jae"), ["kim", "min", "jae"])
        self.assertEqual(ud.name_tokens(None), [])

    def test_player_id(self):
        self.assertEqual(ud.player_id({"player": "Harry Kane", "born": 1993}), "Harry Kane|1993")
        self.assertEqual(ud.player_id({"player": "Pedri", "born": None}), "Pedri|")

    def test_season_rows(self):
        header = ["Player", "Nation", "Pos", "Squad", "Comp", "Age", "Born", "MP", "Min", "Gls",
                  "Int", "Int_stats_misc", "GA", "Saves"]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "players_data-2025_2026.csv"
            with path.open("w", encoding="utf-8", newline="") as fh:
                w = csv.writer(fh)
                w.writerow(header)
                w.writerow(["Harry Kane", "eng ENG", "FW", "Bayern Munich", "de Bundesliga", "32-045", "1993",
                            "34", "2,950", "36", "3", "5", "9", "1"])
                w.writerow(["Manuel Neuer", "de GER", "GK", "Bayern Munich", "de Bundesliga", "39-200", "1986",
                            "30", "2700", "", "", "", "30", "70"])
                w.writerow(["", "", "", "", "", "", "", "", "", "", "", "", "", ""])  # empty line in the CSV
            rows = list(ud.season_rows(path))
        self.assertEqual(len(rows), 2)
        kane, neuer = rows
        self.assertEqual(kane["season"], "2025/26")
        self.assertEqual((kane["nation"], kane["comp"], kane["age"], kane["born"]), ("ENG", "Bundesliga", 32, 1993))
        self.assertEqual(kane["min"], 2950)
        self.assertEqual(kane["int"], 5, "the _stats_misc column wins over a same-named one")
        self.assertIsNone(kane["ga"], "goalkeeper stats are dropped for outfield players")
        self.assertIsNone(kane["xg"], "a column missing from the CSV is None")
        self.assertEqual((neuer["ga"], neuer["saves"]), (30, 70))
        self.assertIsNone(neuer["gls"])

    def test_merge_combines_a_transfer(self):
        a = {k: None for k in ud.NUM_FIELDS} | {"player": "Marc Guéhi", "squad": "Crystal Palace", "comp": "Premier League",
                                                "min": 1500, "gls": 1, "ast": None}
        b = {k: None for k in ud.NUM_FIELDS} | {"player": "Marc Guéhi", "squad": "Manchester City", "comp": "Premier League",
                                                "min": 1800, "gls": 2, "ast": 1}
        m = ud.merge([a, b])
        self.assertEqual(m["squad"], "Manchester City / Crystal Palace", "club with most minutes first")
        self.assertEqual(m["comp"], "Premier League", "the same league only once")
        self.assertEqual((m["min"], m["gls"], m["ast"]), (3300, 3, 1))
        self.assertIsNone(m["xg"])
        self.assertIs(ud.merge([a]), a)


class DataFiles(unittest.TestCase):
    """write_players and read_players must round-trip (read_players feeds update_cups.py)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "data").mkdir()
        patches = [mock.patch.object(ud, "ROOT", root), mock.patch.object(ud, "OUT_FILE", root / "data" / "players.js")]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.root = root

    def tearDown(self):
        self.tmp.cleanup()

    def make(self, season, player, born, **values):
        r = {k: None for k in ud.FIELDS} | {"season": season, "player": player, "born": born, "nation": "ENG",
                                            "pos": "FW", "squad": "Club", "comp": "Premier League", "age": 25}
        r.update(values)
        return r

    def test_round_trip(self):
        merged = [
            self.make("2024/25", "Alpha", 2000, mp=10, min=900, gls=3),
            self.make("2025/26", "Alpha", 2000, mp=5, min=400, gls=1, xg=1.25),
            self.make("2025/26", "Beta", None, pos="GK", squad="Other / Club", mp=2, min=180, ga=3, nation=None),
        ]
        available = {"2024/25": ["gls", "min", "mp"], "2025/26": ["ga", "gls", "min", "mp", "xg"]}
        stale = self.root / "data" / "players-2023-24.js"
        stale.write_text("old", encoding="utf-8")
        with mock.patch("builtins.print"):
            ud.write_players(merged, available, "2026-01-01")
        self.assertFalse(stale.exists(), "season files of an earlier run are removed")

        meta, seasons = ud.read_players()
        self.assertEqual(meta["generated"], "2026-01-01")
        self.assertEqual(meta["seasons"], ["2024/25", "2025/26"])
        self.assertNotIn("fotmob", meta)
        self.assertEqual(sorted(seasons), ["2024/25", "2025/26"])
        alpha = next(r for r in seasons["2025/26"] if r["player"] == "Alpha")
        beta = next(r for r in seasons["2025/26"] if r["player"] == "Beta")
        self.assertEqual((alpha["id"], alpha["gls"], alpha["xg"], alpha["ga"]), ("Alpha|2000", 1, 1.25, None))
        self.assertEqual((beta["id"], beta["squad"], beta["ga"], beta["nation"]), ("Beta|", "Other / Club", 3, ""))
        self.assertNotIn("xg", seasons["2024/25"][0], "fields a season does not have are not stored")

    def test_load_js_reads_both_file_shapes(self):
        a = self.root / "a.js"
        a.write_text('// x\nwindow.X = {"k":[1,2]};\n', encoding="utf-8")
        b = self.root / "b.js"
        b.write_text('// x\n(window.Y = window.Y || {})["2024/25"] = {"season":"2024/25"};\n', encoding="utf-8")
        self.assertEqual(ud.load_js(a), {"k": [1, 2]})
        self.assertEqual(ud.load_js(b), {"season": "2024/25"})

    def test_read_players_without_data(self):
        self.assertEqual(ud.read_players(), ({}, {}))


if __name__ == "__main__":
    unittest.main()
