"""Shared set-up for the tests: makes the scripts importable and builds small rows of our player data."""

import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))


def row(player, born, comp="La Liga", squad="Club", minutes=900, season="2025/26", **extra):
    """One of our player rows (as read_players returns them), with the fields the matching uses."""
    r = {"season": season, "player": player, "born": born, "comp": comp, "squad": squad, "min": minutes,
         "pos": extra.pop("pos", "MF")}
    r.update(extra)
    r["id"] = f"{player}|{born if born is not None else ''}"
    return r
