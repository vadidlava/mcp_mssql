#!/usr/bin/env python3
"""Validate an escalation record in PLAN.md and an evidence pack.

Usage:
    python3 check-escalation.py <plan-file> [--pack <pack-file>]

Checks in PLAN.md section 9:
  (a) The escalation check is recorded: the four triggers, each with its
      evidence, and the decision whether to escalate.
  (b) When the decision is to escalate: the fronts are named, one
      sub-orchestrator per front, a sub-plan link per front, and the
      guardrails are in the record.

With --pack, checks the evidence pack is complete:
  (c) Synthesis, tester evidence (commands and exit codes), reviewer
      findings with a severity, open checkboxes, and deviations from
      the plan are all present.

Exit 0 prints what was verified. Any failure exits 1 and lists each
failure. Only the Python standard library is used; runs on macOS,
Linux, Windows.
"""

import re
import sys
from pathlib import Path

HEADING_RE = re.compile(r"^#{1,4}\s+(.*)$")

# Trigger evidence patterns, one per trigger of the escalation rule.
TRIGGERS = [
    ("trigger 1 (3 or more independent fronts)",
     re.compile(r"3\s*(\+|or more)\s*(independent\s+)?fronts?", re.IGNORECASE)),
    ("trigger 2 (each front needs its own implement -> test -> review cycle)",
     re.compile(r"implement\s*(→|->|to)\s*test\s*(→|->|to)\s*review",
                re.IGNORECASE)),
    ("trigger 3 (direct delegation would overflow synthesis/re-verification capacity)",
     re.compile(r"capacit", re.IGNORECASE)),
    ("trigger 4 (cost justified in writing)",
     re.compile(r"justified in writing", re.IGNORECASE)),
]

SEVERITIES = ("critical", "high", "medium", "low")


def heading_text(line):
    """Normalised text of a heading line, or None if not a heading."""
    m = HEADING_RE.match(line)
    if not m:
        return None
    return re.sub(r"^[\s#*\d.\-]+", "", m.group(1)).strip().lower()


def section_lines(lines, number):
    """Lines of the section whose heading starts with '<number>.', or None."""
    start = None
    for i, line in enumerate(lines):
        if re.match(rf"^#{{1,4}}\s+{number}\b", line):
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


def check_plan(text):
    """Return (failures, escalating, fronts)."""
    failures = []
    lines = text.splitlines()
    section = section_lines(lines, 9)
    if section is None:
        return (["FAIL: PLAN.md section 9 is missing"], False, 0)
    joined = "\n".join(section)
    if "escalat" not in joined.lower():
        failures.append(
            "FAIL: no escalation check recorded in PLAN.md section 9"
        )
        return (failures, False, 0)
    for label, pattern in TRIGGERS:
        if not pattern.search(joined):
            failures.append(f"FAIL: {label} not evidenced in section 9")
    escalating = bool(
        re.search(r"escalat(e|ing|ion)\b.*\b(yes|approved|proceed)",
                  joined, re.IGNORECASE)
        or re.search(r"decision:\s*escalate", joined, re.IGNORECASE)
    )
    fronts = len(re.findall(r"(?im)^\s*-\s*front\b", joined))
    if escalating:
        if fronts == 0:
            failures.append("FAIL: escalating but no front is named in section 9")
        if not re.search(r"sub-orchestrator", joined, re.IGNORECASE):
            failures.append(
                "FAIL: escalating but no sub-orchestrator per front is recorded"
            )
        if not re.search(r"sub-plan", joined, re.IGNORECASE):
            failures.append(
                "FAIL: escalating but no sub-plan link is recorded"
            )
        if not re.search(r"guardrail", joined, re.IGNORECASE):
            failures.append(
                "FAIL: escalating but the guardrails are not in the record"
            )
    return (failures, escalating, fronts)


def check_pack(text):
    """Return failures for an evidence pack."""
    failures = []
    lowered = text.lower()
    if "synthesis" not in lowered:
        failures.append("FAIL: evidence pack has no synthesis section")
    if not re.search(r"command", lowered) or not re.search(
            r"exit code", lowered):
        failures.append(
            "FAIL: evidence pack has no tester evidence "
            "(commands and exit codes)"
        )
    if not any(sev in lowered for sev in SEVERITIES):
        failures.append(
            "FAIL: evidence pack has no reviewer finding with a severity "
            "(Critical / High / Medium / Low)"
        )
    if "open checkbox" not in lowered and "[ ]" not in text:
        failures.append(
            "FAIL: evidence pack has no open-checkboxes section"
        )
    if "deviation" not in lowered:
        failures.append(
            "FAIL: evidence pack has no deviations section"
        )
    return failures


def main(argv):
    if len(argv) < 2 or len(argv) > 4:
        print("usage: check-escalation.py <plan-file> [--pack <pack-file>]")
        return 2
    plan_path = Path(argv[1])
    pack_path = None
    if len(argv) == 4:
        if argv[2] != "--pack":
            print("usage: check-escalation.py <plan-file> [--pack <pack-file>]")
            return 2
        pack_path = Path(argv[3])
    if not plan_path.is_file():
        print(f"FAIL: plan file not found: {plan_path}")
        return 1
    text = plan_path.read_text(encoding="utf-8", errors="replace")
    failures, escalating, fronts = check_plan(text)
    verified = f"escalation check recorded in section 9"
    if escalating:
        verified += f"; escalating with {fronts} front(s)"
    else:
        verified += "; decision: not escalating"
    if pack_path is not None:
        if not pack_path.is_file():
            print(f"FAIL: evidence pack not found: {pack_path}")
            return 1
        pack_text = pack_path.read_text(encoding="utf-8", errors="replace")
        failures.extend(check_pack(pack_text))
        verified += "; evidence pack complete"
    if failures:
        print("\n".join(failures))
        return 1
    print(f"OK: {verified}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
