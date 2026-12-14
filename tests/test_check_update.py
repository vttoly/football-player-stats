"""Tests for scripts/check_update.py, the check before the GitHub Action commits a data update: runs it in a
throwaway git repository with made-up data files."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import helpers  # noqa: F401  (makes the scripts importable)
import check_update as cu


def season_file(season, players):
    payload = {"season": season, "fields": ["player"], "lookups": {}, "rows": [[p] for p in players]}
    return ("// Generated\n(window.PLAYER_SEASONS = window.PLAYER_SEASONS || {})[" + json.dumps(season) + "] = "
            + json.dumps(payload) + ";\n")


def index_file(generated, seasons):
    meta = {"generated": generated, "seasons": seasons,
            "files": {s: f"data/players-{s.replace('/', '-')}.js" for s in seasons}}
    return "// Generated\nwindow.PLAYER_DATA = " + json.dumps(meta, separators=(",", ":")) + ";\n"


class CheckUpdate(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "data").mkdir()
        self.write("2026-01-01", {"2024/25": [f"P{i}" for i in range(100)], "2025/26": [f"Q{i}" for i in range(50)]})
        self.git("init", "-q")
        self.git("add", "-A")
        self.git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "data")
        self.out = self.root / "github_output"
        for p in [mock.patch.object(cu, "ROOT", self.root), mock.patch("builtins.print"),
                  mock.patch.dict(os.environ, {"GITHUB_OUTPUT": str(self.out)}),
                  mock.patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(self.root / "summary")})]:
            p.start()
            self.addCleanup(p.stop)

    def tearDown(self):
        self.tmp.cleanup()

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.root, capture_output=True, text=True, check=True).stdout

    def write(self, generated, seasons):
        (self.root / "data" / "players.js").write_text(index_file(generated, list(seasons)), encoding="utf-8")
        for s, players in seasons.items():
            (self.root / "data" / f"players-{s.replace('/', '-')}.js").write_text(season_file(s, players), encoding="utf-8")

    def run_check(self):
        with self.assertRaises(SystemExit) as ctx:
            cu.main()
        output = self.out.read_text(encoding="utf-8") if self.out.exists() else ""
        return ctx.exception.code, output

    def test_nothing_changed(self):
        self.assertEqual(self.run_check(), (0, "changed=false\n"))

    def test_only_the_date_stamp_changed(self):
        self.write("2026-01-02", {"2024/25": [f"P{i}" for i in range(100)], "2025/26": [f"Q{i}" for i in range(50)]})
        self.assertEqual(self.run_check(), (0, "changed=false\n"))
        self.assertEqual(self.git("status", "--porcelain"), "?? github_output\n?? summary\n",
                         "the date-only change is thrown away")

    def test_new_players(self):
        self.write("2026-01-02", {"2024/25": [f"P{i}" for i in range(100)], "2025/26": [f"Q{i}" for i in range(55)]})
        self.assertEqual(self.run_check(), (0, "changed=true\n"))
        message = (self.root / "data" / "raw" / "commit-message.txt").read_text(encoding="utf-8")
        self.assertIn("2025/26: 50 → 55 players", message)

    def test_new_season(self):
        self.write("2026-01-02", {"2024/25": [f"P{i}" for i in range(100)], "2025/26": [f"Q{i}" for i in range(50)],
                                  "2026/27": ["R1", "R2"]})
        code, output = self.run_check()
        self.assertEqual((code, output), (0, "changed=true\n"))
        self.assertIn("2026/27: new season, 2 players", (self.root / "summary").read_text(encoding="utf-8"))

    def test_season_lost_too_many_players(self):
        self.write("2026-01-02", {"2024/25": [f"P{i}" for i in range(80)], "2025/26": [f"Q{i}" for i in range(50)]})
        self.assertEqual(self.run_check(), (1, "changed=false\n"))
        self.assertIn("2024/25: only 80 players, before 100", (self.root / "summary").read_text(encoding="utf-8"))

    def test_a_few_players_less_is_fine(self):
        self.write("2026-01-02", {"2024/25": [f"P{i}" for i in range(95)], "2025/26": [f"Q{i}" for i in range(50)]})
        self.assertEqual(self.run_check(), (0, "changed=true\n"))

    def test_season_missing(self):
        (self.root / "data" / "players-2025-26.js").unlink()
        self.write("2026-01-02", {"2024/25": [f"P{i}" for i in range(100)]})
        code, _ = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("2025/26 is missing", (self.root / "summary").read_text(encoding="utf-8"))

    def test_broken_file(self):
        (self.root / "data" / "cups.js").write_text("window.CUP_DATA = {broken", encoding="utf-8")
        code, output = self.run_check()
        self.assertEqual((code, output), (1, "changed=false\n"))
        self.assertIn("cups.js does not parse", (self.root / "summary").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
