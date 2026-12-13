#!/usr/bin/env python3
"""Validate a code review report's format.

Usage:
    python3 check-review.py <review-file> [--root <dir>]

Checks:
  (a) A Summary section exists with a Verdict line naming one of
      Approve / Approve with nits / Request changes / Block.
  (b) Every finding heading has the form
      "### [Severity] Category — file:line" with Severity one of
      Critical / High / Medium / Low / Nit. A heading without a
      severity, or without a file:line, fails.
  (c) Every finding block has a "- Why:" line (the evidence for the
      finding — a finding without evidence fails). Critical and High
      findings also need "- Fix:" and "- Repro:" lines.
  (d) Findings are sorted by severity, Critical first, Nit last;
      within a severity, by file, then line.
  (e) Every severity tier with no findings is stated explicitly as
      "None at <Tier>".
  (f) With --root, every cited file exists under that directory and
      reaches the cited line.

Exit 0 prints "OK: N findings verified, verdict <V>".
Any failure exits 1 and lists each failure.
Only the Python standard library is used; runs on macOS, Linux, Windows.
"""

import re
import sys
from pathlib import Path

SEVERITIES = ["Critical", "High", "Medium", "Low", "Nit"]
RANK = {name: i for i, name in enumerate(SEVERITIES)}
VERDICTS = ["Approve", "Approve with nits", "Request changes", "Block"]

# "### [High] Security — sample.py:2" (dash or em dash before the location)
FINDING_RE = re.compile(
    r"^###\s+\[(.+?)\]\s+(.+?)\s+[-—]\s+(\S+):(\d+)\s*$"
)
VERDICT_RE = re.compile(r"^\s*-\s*Verdict:\s*(.+?)\s*$")
NONE_RE = re.compile(r"^\s*-\s*None at (Critical|High|Medium|Low|Nit)\s*$")
WHY_RE = re.compile(r"^\s*-\s*Why:\s*\S")
FIX_RE = re.compile(r"^\s*-\s*Fix:\s*\S")
REPRO_RE = re.compile(r"^\s*-\s*Repro:\s*\S")
HEADING_RE = re.compile(r"^#{1,4}\s+(.*)$")


def parse_findings(lines):
    """Return (findings, failures) from the review text.

    Each finding is a dict with severity, category, file, line and the
    flags why/fix/repro found in its block (up to the next heading).
    A heading that is not a well-formed finding is a failure, not a
    finding — except "None at <Tier>" lines, which are not headings.
    """
    findings = []
    failures = []
    current = None

    def close():
        nonlocal current
        if current is not None:
            findings.append(current)
        current = None

    in_findings = False
    for line in lines:
        heading = HEADING_RE.match(line)
        if heading:
            text = heading.group(1).strip()
            if text.lower() == "findings":
                in_findings = True
                close()
                continue
            if in_findings and heading.group(0).startswith("## "):
                # A new level-2 section ends the Findings section.
                in_findings = False
                close()
                continue
            if in_findings and line.startswith("### "):
                close()
                m = FINDING_RE.match(line)
                if m:
                    severity, category, path_text, line_no = m.groups()
                    if severity not in RANK:
                        failures.append(
                            f"FAIL: unknown severity '{severity}' in "
                            f"finding heading: {line.strip()}"
                        )
                        current = None
                        continue
                    current = {
                        "severity": severity,
                        "category": category.strip(),
                        "file": path_text,
                        "line": int(line_no),
                        "why": False,
                        "fix": False,
                        "repro": False,
                        "heading": line.strip(),
                    }
                else:
                    failures.append(
                        "FAIL: finding heading without severity or "
                        f"without file:line: {line.strip()}"
                    )
                    current = None
                continue
            close()
            continue
        if current is not None:
            if WHY_RE.match(line):
                current["why"] = True
            if FIX_RE.match(line):
                current["fix"] = True
            if REPRO_RE.match(line):
                current["repro"] = True
    close()
    return findings, failures


def main(argv):
    root = None
    positional = []
    i = 1
    while i < len(argv):
        if argv[i] == "--root":
            if i + 1 >= len(argv):
                print("usage: check-review.py <review-file> [--root <dir>]")
                return 2
            root = Path(argv[i + 1])
            i += 2
        else:
            positional.append(argv[i])
            i += 1
    if len(positional) != 1:
        print("usage: check-review.py <review-file> [--root <dir>]")
        return 2
    review_path = Path(positional[0])
    if not review_path.is_file():
        print(f"FAIL: review file not found: {review_path}")
        return 1
    text = review_path.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    failures = []

    # (a) Verdict present and one of the four.
    verdict = None
    for line in lines:
        m = VERDICT_RE.match(line)
        if m:
            verdict = m.group(1).strip()
            break
    if verdict is None:
        failures.append("FAIL: no 'Verdict:' line in the Summary")
    elif verdict not in VERDICTS:
        failures.append(
            f"FAIL: unknown verdict '{verdict}' — expected one of: "
            + ", ".join(VERDICTS)
        )

    # (b)–(c) Findings well-formed and evidenced.
    findings, parse_failures = parse_findings(lines)
    failures.extend(parse_failures)
    for f in findings:
        where = f["heading"]
        if not f["why"]:
            failures.append(
                f"FAIL: finding without evidence (no '- Why:' line): {where}"
            )
        if f["severity"] in ("Critical", "High"):
            if not f["fix"]:
                failures.append(
                    f"FAIL: {f['severity']} finding without '- Fix:' line: {where}"
                )
            if not f["repro"]:
                failures.append(
                    f"FAIL: {f['severity']} finding without '- Repro:' line: {where}"
                )

    # (d) Sorted by severity, then file, then line.
    keys = [(RANK[f["severity"]], f["file"], f["line"]) for f in findings]
    if keys != sorted(keys):
        failures.append(
            "FAIL: findings are not sorted Critical → High → Medium → "
            "Low → Nit (within a tier, by file then line)"
        )

    # (e) Empty tiers stated explicitly.
    present = {f["severity"] for f in findings}
    stated_none = set()
    for line in lines:
        m = NONE_RE.match(line)
        if m:
            stated_none.add(m.group(1))
    for severity in SEVERITIES:
        if severity not in present and severity not in stated_none:
            failures.append(
                f"FAIL: no findings at {severity} and no 'None at {severity}' line"
            )

    # (f) Cited files exist and reach the cited line (only with --root).
    if root is not None:
        seen = set()
        for f in findings:
            key = (f["file"], f["line"])
            if key in seen:
                continue
            seen.add(key)
            target = root / f["file"]
            if not target.is_file():
                failures.append(
                    f"FAIL: cited file does not exist under --root: {f['file']}"
                )
                continue
            total = sum(1 for _ in target.open(encoding="utf-8", errors="replace"))
            if total < f["line"]:
                failures.append(
                    f"FAIL: {f['file']} has {total} lines, no line {f['line']}"
                )

    if failures:
        print("\n".join(failures))
        return 1
    print(f"OK: {len(findings)} findings verified, verdict {verdict}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
