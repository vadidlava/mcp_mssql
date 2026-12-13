#!/usr/bin/env python3
"""Validate a panorama green-light record in PLAN.md section 9.

Usage:
    python3 check-panorama.py <PLAN.md>

Checks:
  (a) Section 9 exists.
  (b) A green-light line is present: "GREEN LIGHT" (full coverage) or
      "DECLARED-SCOPE GREEN LIGHT".
  (c) Full green light: the record states its coverage with file:line
      evidence (at least one file:line citation in the green-light
      block) and names which axis each scope is on (knowledge scope
      and modification scope).
  (d) Declared-scope green light: the record carries all four elements
      — (1) what it covers, with evidence; (2) each blind zone, named,
      with what would be needed to cover it; (3) a concrete condition
      before touching each blind zone; (4) the modification scope the
      green light covers — and the reason 100% is not attainable.

Exit 0 prints "OK: ...".
Any failure exits 1 and lists each failure.
Only the Python standard library is used; runs on macOS, Linux, Windows.
"""

import re
import sys
from pathlib import Path

HEADING_RE = re.compile(r"^#{1,4}\s+(.*)$")
CITATION_RE = re.compile(
    r"(?<![\w/.])([A-Za-z0-9_][\w./-]*\.[A-Za-z0-9]{1,10}):(\d+)\b"
)

DECLARED_ELEMENTS = [
    ("coverage", re.compile(r"coverage\s*:", re.IGNORECASE)),
    ("blind zones", re.compile(r"blind zone", re.IGNORECASE)),
    ("condition per blind zone", re.compile(r"condition", re.IGNORECASE)),
    (
        "modification scope",
        re.compile(r"modification scope\s*:", re.IGNORECASE),
    ),
]


def section_lines(lines, start_pred):
    """Lines of the section whose heading satisfies start_pred.

    The section ends at the next heading of equal or higher level.
    Returns None when no such heading exists.
    """
    start = None
    start_level = None
    for i, line in enumerate(lines):
        m = HEADING_RE.match(line)
        if m and start_pred(m.group(1).strip()):
            start = i
            start_level = len(line) - len(line.lstrip("#"))
            break
    if start is None:
        return None
    block = []
    for line in lines[start + 1:]:
        m = HEADING_RE.match(line)
        if m and len(line) - len(line.lstrip("#")) <= start_level:
            break
        block.append(line)
    return block


def is_section9_heading(text):
    return text.startswith("9.") or text.startswith("9 ")


def main(argv):
    if len(argv) != 2:
        print("usage: check-panorama.py <PLAN.md>")
        return 2
    plan = Path(argv[1])
    if not plan.is_file():
        print(f"FAIL: PLAN.md file not found: {plan}")
        return 1
    lines = plan.read_text(encoding="utf-8", errors="replace").splitlines()
    failures = []

    # (a) Section 9 exists.
    section = section_lines(lines, is_section9_heading)
    if section is None:
        print("FAIL: PLAN.md section 9 (team evaluation) is missing")
        return 1

    # (b) A green-light line is present; find its block (to the next
    # bullet at the same level or the end of the section).
    green_idx = None
    declared = False
    for i, line in enumerate(section):
        if "GREEN LIGHT" in line.upper():
            green_idx = i
            declared = "DECLARED" in line.upper()
            break
    if green_idx is None:
        print(
            "FAIL: no green-light record in section 9 — neither "
            "'GREEN LIGHT' nor 'DECLARED-SCOPE GREEN LIGHT'"
        )
        return 1
    block = section[green_idx:]
    block_text = "\n".join(block)

    if not declared:
        # (c) Full green light: coverage with file:line evidence, and
        # both scope axes named.
        if "coverage" not in block_text.lower():
            failures.append(
                "FAIL: full green light states no coverage"
            )
        elif not CITATION_RE.search(block_text):
            failures.append(
                "FAIL: full green light coverage has no file:line evidence"
            )
        if "knowledge scope" not in block_text.lower():
            failures.append(
                "FAIL: full green light does not name the knowledge scope"
            )
        if "modification scope" not in block_text.lower():
            failures.append(
                "FAIL: full green light does not name the modification scope"
            )
    else:
        # (d) Declared scope: all four elements, plus the reason 100%
        # is not attainable.
        for label, pattern in DECLARED_ELEMENTS:
            if not pattern.search(block_text):
                failures.append(
                    f"FAIL: declared-scope green light is missing its "
                    f"'{label}' element"
                )
        if "100%" not in block_text or "not attainable" not in block_text.lower():
            failures.append(
                "FAIL: declared-scope green light records no reason why "
                "100% is not attainable"
            )
        if not CITATION_RE.search(block_text):
            failures.append(
                "FAIL: declared-scope coverage has no file:line evidence"
            )

    if failures:
        print("\n".join(failures))
        return 1
    kind = "declared-scope" if declared else "full"
    print(f"OK: {kind} green light recorded in section 9")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
