#!/usr/bin/env python3
"""Validate the "Language guide" block of a brief or PLAN.md.

Usage:
    python3 check-language-guide.py <brief-or-plan-file>

Checks in the "Language guide" block (the block starting at a heading or
line containing "Language guide", up to the next heading):
  (a) The block exists and names the language.
  (b) It names the version the project uses (a version number such as
      3.12, or a language edition such as ES2022 or ES6+).
  (c) It references the language's official documentation for that
      version (the word "official" together with documentation, guide,
      reference or specification).

The validator checks form only: it cannot tell whether the guide was
actually read or whether the reference is the right one. Only the
Python standard library is used; runs on macOS, Linux, Windows.
"""

import re
import sys
from pathlib import Path

HEADING_RE = re.compile(r"^#{1,4}\s+(.*)$")
VERSION_RE = re.compile(r"\b\d+\.\d+(\.\d+)?\b|\bES\d{4}\b|\bES6\+")
OFFICIAL_WORDS = ("documentation", "guide", "reference", "specification")


def find_language_guide_block(lines):
    """Lines of the "Language guide" block, or None if missing."""
    start = None
    for i, line in enumerate(lines):
        if "language guide" in line.lower():
            start = i
            break
    if start is None:
        return None
    block = [lines[start]]
    for line in lines[start + 1:]:
        if HEADING_RE.match(line):
            break
        block.append(line)
    return block


def main(argv):
    if len(argv) != 2:
        print("usage: check-language-guide.py <brief-or-plan-file>")
        return 2
    path = Path(argv[1])
    if not path.is_file():
        print(f"FAIL: file not found: {path}")
        return 1
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    failures = []
    block = find_language_guide_block(lines)
    if block is None:
        print("FAIL: 'Language guide' block is missing")
        return 1
    joined = "\n".join(block)
    lowered = joined.lower()
    language = re.search(r"language\s*:\s*([A-Za-z][\w+#.]*)", joined,
                          re.IGNORECASE)
    if not language:
        failures.append(
            "FAIL: 'Language guide' block does not name the language "
            "(add 'Language: <name>')"
        )
    else:
        language_name = language.group(1)
    if not VERSION_RE.search(joined):
        failures.append(
            "FAIL: 'Language guide' block does not name the version "
            "(add a version number or edition, e.g. 3.12 or ES2022)"
        )
    if "official" not in lowered or not any(
            word in lowered for word in OFFICIAL_WORDS):
        failures.append(
            "FAIL: 'Language guide' block does not reference the official "
            "documentation for that version"
        )
    if failures:
        print("\n".join(failures))
        return 1
    print(
        f"OK: language guide names {language_name}, a version, "
        "and the official documentation"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
