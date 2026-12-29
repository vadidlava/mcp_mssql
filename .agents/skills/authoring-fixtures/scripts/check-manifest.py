#!/usr/bin/env python3
"""Validate a self-test manifest.

Usage:
    python3 check-manifest.py <manifest-file>

Manifest entry format (one per line):
    - <fixture-path> — expected: pass|fail — <rule or case it tests>

Checks:
  (a) Every entry has an expected result: "expected: pass" or
      "expected: fail".
  (b) Every fixture file named in the manifest exists. Paths resolve
      against the manifest's directory first, then the working directory.

Exit 0 prints "OK: N fixtures registered, all with expected results".
Any failure exits 1 and lists each failure. Only the Python standard
library is used; runs on macOS, Linux, Windows.
"""

import re
import sys
from pathlib import Path

ENTRY_RE = re.compile(
    r"^\s*-\s+(\S+)\s+—\s+expected:\s*(pass|fail)\b", re.IGNORECASE
)
# An entry line that names a fixture but carries no expected result.
BARE_ENTRY_RE = re.compile(r"^\s*-\s+(\S+)\s+—")


def resolve(path_text, manifest_dir):
    """Resolve a fixture path: manifest dir first, then working dir."""
    path = Path(path_text)
    if path.is_file():
        return path
    if manifest_dir is not None:
        candidate = manifest_dir / path_text
        if candidate.is_file():
            return candidate
    return path


def main(argv):
    if len(argv) != 2:
        print("usage: check-manifest.py <manifest-file>")
        return 2
    manifest_path = Path(argv[1])
    if not manifest_path.is_file():
        print(f"FAIL: manifest file not found: {manifest_path}")
        return 1
    text = manifest_path.read_text(encoding="utf-8", errors="replace")
    manifest_dir = manifest_path.resolve().parent
    failures = []
    entries = 0
    seen = set()
    for line in text.splitlines():
        m = ENTRY_RE.match(line)
        if m:
            entries += 1
            path_text = m.group(1)
            if path_text in seen:
                failures.append(
                    f"FAIL: duplicate manifest entry: {path_text}"
                )
                continue
            seen.add(path_text)
            if not resolve(path_text, manifest_dir).is_file():
                failures.append(
                    f"FAIL: fixture file does not exist: {path_text}"
                )
            continue
        bare = BARE_ENTRY_RE.match(line)
        if bare:
            failures.append(
                f"FAIL: manifest entry has no expected result: "
                f"{bare.group(1)} (add 'expected: pass' or 'expected: fail')"
            )
    if entries == 0 and not failures:
        failures.append("FAIL: manifest has no fixture entries")
    if failures:
        print("\n".join(failures))
        return 1
    print(
        f"OK: {entries} fixture(s) registered, all with expected results"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
