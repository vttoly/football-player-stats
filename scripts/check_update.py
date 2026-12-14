#!/usr/bin/env python3
"""Checks the data an update run has just written to data/, against the last commit.

Used by the GitHub Action (.github/workflows/update-data.yml) after scripts/update_data.py and
scripts/update_cups.py:

  - Fails (exit code 1) if the new data looks broken: a file that does not parse, a season that
    has gone missing, or a season with far fewer players than before (a bad download, say).
    Nothing is committed then.
  - If the only change is the "generated" date stamp, it restores the files, so no commit is made.
  - Otherwise it prints a short summary (also used as the commit message body).

With GITHUB_OUTPUT set it writes changed=true|false there, and the summary to GITHUB_STEP_SUMMARY.

Usage:
    python3 scripts/check_update.py
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = "data"
# A season may lose a few players between runs (FBref merges duplicates), but not this many.
MIN_SHARE = 0.9
STAMP = re.compile(r'"generated":"\d{4}-\d{2}-\d{2}"')


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout


def old_text(path):
    """The file as in the last commit, or None if it is new."""
    try:
        return git("show", f"HEAD:{path}")
    except subprocess.CalledProcessError:
        return None


def parse(text):
    """The data of a generated file: "window.X = {...};" or "(window.X = …)["2024/25"] = {...};"."""
    return json.loads(text[text.index('= {"') + 2:].strip().rstrip(";"))


def changed_files():
    """Paths under data/ that differ from the last commit (modified, new or deleted)."""
    out = git("status", "--porcelain", "--untracked-files=all", "--", DATA)
    return sorted(line[3:] for line in out.splitlines() if line[3:].endswith(".js"))


def season_counts(read):
    """{season: number of players} from players.js and the season files it lists."""
    meta = parse(read("data/players.js"))
    return {season: len(parse(read(rel))["rows"]) for season, rel in meta["files"].items()}


def main():
    errors, lines = [], []
    files = changed_files()

    # Every generated file must still parse.
    for path in sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / DATA).glob("*.js")):
        try:
            parse((ROOT / path).read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001 – any parse error is a broken file
            errors.append(f"{path} does not parse: {exc}")

    if not errors:
        before = season_counts(old_text) if old_text("data/players.js") else {}
        after = season_counts(lambda p: (ROOT / p).read_text(encoding="utf-8"))
        for season, n in sorted(before.items()):
            if season not in after:
                errors.append(f"{season} is missing from the new data")
            elif after[season] < MIN_SHARE * n:
                errors.append(f"{season}: only {after[season]} players, before {n}")
        for season, n in sorted(after.items()):
            if season not in before:
                lines.append(f"{season}: new season, {n:,} players")
            elif n != before[season]:
                lines.append(f"{season}: {before[season]:,} → {n:,} players")

    material = []
    for path in files:
        new = (ROOT / path).read_text(encoding="utf-8") if (ROOT / path).exists() else None
        old = old_text(path)
        if new is None or old is None or STAMP.sub("", new) != STAMP.sub("", old):
            material.append(path)

    changed = bool(material) and not errors
    if errors:
        summary = "Update rejected – nothing committed:\n" + "\n".join(f"- {e}" for e in errors)
    elif not material:
        summary = "No new data (at most the date stamps changed)."
        if files:  # throw the date-only changes away
            git("checkout", "--", *[f for f in files if old_text(f) is not None])
    else:
        summary = "\n".join([f"- {line}" for line in lines]
                            + [f"- changed: {', '.join(Path(p).name for p in material)}"])
    print(summary)

    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as fh:
            fh.write(f"changed={'true' if changed else 'false'}\n")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as fh:
            fh.write("### Data update\n\n" + summary + "\n")
    if changed:
        (ROOT / DATA / "raw").mkdir(exist_ok=True)
        (ROOT / DATA / "raw" / "commit-message.txt").write_text(
            "Update player data\n\n" + summary + "\n", encoding="utf-8")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
