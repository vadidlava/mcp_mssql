#!/usr/bin/env python3
"""Validate a delegation brief.

Usage:
    python3 validate-brief.py <brief-file>
    python3 validate-brief.py            (reads the brief from stdin)

Checks:
  (a) The "Verifiable items" block exists and has at most 6 "- [ ]" lines.
  (b) Every file:line citation exists: the file exists and has at least
      that line. Paths resolve against the working directory first, then
      against the brief file's own directory.
  (c) The brief contains all 7 element headings (TASK, EXPECTED OUTCOME,
      REQUIRED SKILLS, REQUIRED TOOLS, MUST DO, MUST NOT DO, CONTEXT).
  (d) The brief does not ask for discovery: every file the brief asks the
      subagent to read (a "read <path>" instruction outside the "Pieces
      read" and "Design cited" blocks) appears in the brief's "Pieces read"
      block, already read by the orchestrator. A file asked to be read that
      is not listed there is flagged as discovery, not transcription.

Exit 0 prints "OK: N verifiable items, M citations verified".
Any failure exits 1 and lists each failure.
Only the Python standard library is used; runs on macOS, Linux, Windows.
"""

import re
import sys
from pathlib import Path

MAX_ITEMS = 6

ELEMENTS = [
    "task",
    "expected outcome",
    "required skills",
    "required tools",
    "must do",
    "must not do",
    "context",
]

# A citation is <path with an extension>:<line number>, e.g. src/routes/user.js:99
CITATION_RE = re.compile(
    r"(?<![\w/.])([A-Za-z0-9_][\w./-]*\.[A-Za-z0-9]{1,10}):(\d+)\b"
)
ITEM_RE = re.compile(r"^\s*-\s*\[\s\]\s")
HEADING_RE = re.compile(r"^#{1,4}\s+(.*)$")
# A "read <path>" instruction: the brief asks the subagent to read a file.
# "the"/"file" before the path is optional; "re-read" matches too.
READ_RE = re.compile(
    r"\bread\s+(?:(?:the|file)\s+)?"
    r"([A-Za-z0-9_][\w./-]*\.[A-Za-z0-9]{1,10})\b",
    re.IGNORECASE,
)
# A bare file path with an extension, for the "Pieces read" block.
PATH_RE = re.compile(r"[A-Za-z0-9_][\w./-]*\.[A-Za-z0-9]{1,10}")


def heading_text(line):
    """Normalised text of a heading line, or None if not a heading."""
    m = HEADING_RE.match(line)
    if not m:
        return None
    return re.sub(r"^[\s#*\d.\-]+", "", m.group(1)).strip().lower()


def is_items_block_heading(line):
    text = heading_text(line)
    return text is not None and "verifiable items" in text


def find_items_block(lines):
    """Return the lines of the Verifiable items block, or None if missing."""
    start = None
    for i, line in enumerate(lines):
        if is_items_block_heading(line):
            start = i
            break
    if start is None:
        return None
    block = []
    for line in lines[start + 1:]:
        if HEADING_RE.match(line):
            break
        block.append(line)
    return block


def is_pieces_read_heading(line):
    text = heading_text(line)
    return text is not None and "pieces read" in text


def is_design_cited_heading(line):
    text = heading_text(line)
    return text is not None and "design cited" in text


def find_pieces_read(lines):
    """Return the set of files listed in the "Pieces read" block.

    Each entry is stored both as written and by basename, so a brief that
    cites a path by a shorter form still matches. Returns an empty set
    when the block is missing.
    """
    start = None
    for i, line in enumerate(lines):
        if is_pieces_read_heading(line):
            start = i
            break
    if start is None:
        return set()
    pieces = set()
    for line in lines[start + 1:]:
        if HEADING_RE.match(line):
            break
        for path_text in PATH_RE.findall(line):
            pieces.add(path_text)
            pieces.add(Path(path_text).name)
    return pieces


def find_read_requests(lines):
    """Return the files the brief asks the subagent to read.

    Scans every line except those inside the "Pieces read" and "Design
    cited" blocks: the first lists what was already read, the second
    quotes the design — neither asks the subagent to read anything.
    """
    asked = []
    excluded = False
    for line in lines:
        if HEADING_RE.match(line):
            excluded = is_pieces_read_heading(line) or is_design_cited_heading(line)
            continue
        if excluded:
            continue
        for path_text in READ_RE.findall(line):
            asked.append(path_text)
    return asked


def find_missing_elements(lines):
    found = set()
    for line in lines:
        text = heading_text(line)
        if text is None:
            continue
        for element in ELEMENTS:
            if text.startswith(element):
                found.add(element)
    return [e for e in ELEMENTS if e not in found]


def resolve(path_text, brief_dir):
    """Resolve a cited path: working directory first, then the brief's dir."""
    path = Path(path_text)
    if path.is_file():
        return path
    if brief_dir is not None:
        candidate = brief_dir / path_text
        if candidate.is_file():
            return candidate
    return path


def main(argv):
    if len(argv) > 2:
        print("usage: validate-brief.py [<brief-file>]")
        return 2
    if len(argv) == 2:
        brief_path = Path(argv[1])
        if not brief_path.is_file():
            print(f"FAIL: brief file not found: {brief_path}")
            return 1
        text = brief_path.read_text(encoding="utf-8", errors="replace")
        brief_dir = brief_path.resolve().parent
    else:
        text = sys.stdin.read()
        brief_dir = None

    lines = text.splitlines()
    failures = []

    # (a) Verifiable items block: present, at most MAX_ITEMS items.
    block = find_items_block(lines)
    if block is None:
        failures.append("FAIL: 'Verifiable items' block is missing")
        item_count = 0
    else:
        item_count = sum(1 for line in block if ITEM_RE.match(line))
        if item_count > MAX_ITEMS:
            failures.append(
                f"FAIL: {item_count} verifiable items, max is {MAX_ITEMS} "
                "(split the work into phases)"
            )

    # (b) Every file:line citation exists and reaches that line.
    citations = CITATION_RE.findall(text)
    verified = 0
    seen = set()
    for path_text, line_no in citations:
        key = (path_text, line_no)
        if key in seen:
            continue
        seen.add(key)
        target = resolve(path_text, brief_dir)
        if not target.is_file():
            failures.append(f"FAIL: cited file does not exist: {path_text}")
            continue
        try:
            total = sum(1 for _ in target.open(encoding="utf-8", errors="replace"))
        except OSError as exc:
            failures.append(f"FAIL: cannot read cited file {path_text}: {exc}")
            continue
        if total < int(line_no):
            failures.append(
                f"FAIL: {path_text} has {total} lines, no line {line_no}"
            )
        else:
            verified += 1

    # (c) All 7 element headings present.
    for element in find_missing_elements(lines):
        failures.append(f"FAIL: missing element heading: {element}")

    # (d) No discovery: every file the brief asks the subagent to read must
    # appear in the "Pieces read" block (already read by the orchestrator).
    pieces = find_pieces_read(lines)
    seen_asked = set()
    for path_text in find_read_requests(lines):
        if path_text in seen_asked:
            continue
        seen_asked.add(path_text)
        if path_text not in pieces and Path(path_text).name not in pieces:
            failures.append(
                f"FAIL: brief asks the subagent to read {path_text}, "
                'which is not in "Pieces read" — transcribe, don\'t '
                "delegate discovery"
            )

    if failures:
        print("\n".join(failures))
        return 1
    print(f"OK: {item_count} verifiable items, {verified} citations verified")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
