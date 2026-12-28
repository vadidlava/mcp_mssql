#!/usr/bin/env python3
"""Validate a PLAN.md section 9 evaluation record.

Usage:
    python3 validate-evaluation.py <PLAN.md>

Checks:
  (a) A section 9 exists.
  (b) At least one verdict line is present in it: a line naming an agent
      with a verdict word (keep / improve / delete / create) and a reason.
  (c) The team for the task is assigned in it.
  (d) The trigger for the next evaluation is set in it.
  (e) A sequence entry is present in it: a line stating whether the
      complete panorama existed and the deviation-stopping workflow
      gates were defined by the architect(s) before any code was
      delegated — or that implementation started without them (a
      recorded failure).
  (f) Section 9 records the periodic trigger as a count: a number of
      delegated tasks after which the next periodic evaluation runs.
  (g) Section 10 records the running delegation count: delegations
      since the last periodic evaluation.
  (h) The evaluation is not due: when the running count in section 10
      has reached the trigger recorded in section 9, the periodic
      evaluation must run before the next delegation. The count resets
      to 0 when a periodic evaluation is recorded, so a count at or
      above the trigger means no evaluation has run since.

Exit 0 prints what was found; any failure exits 1 and lists what is missing.
Only the Python standard library is used; runs on macOS, Linux, Windows.
"""

import re
import sys
from pathlib import Path

SECTION9_RE = re.compile(r"^#{1,3}\s*9[\.\)\s]")
SECTION10_RE = re.compile(r"^#{1,3}\s*10[\.\)\s]")
# The block ends at the next level-1 or level-2 heading only: level-3
# subheadings (###) inside section 9 are part of the section, not its end.
# (An earlier version cut at any heading and gave a false negative on a
# section 9 structured with ### subsections.)
HEADING_RE = re.compile(r"^#{1,2}\s+")
# Periodic trigger count in section 9: "trigger ... <n> delegated tasks".
TRIGGER_COUNT_RE = re.compile(
    r"trigger\b[^0-9\r\n]{0,80}?(\d+)\s+delegated tasks?",
    re.IGNORECASE,
)
# Running delegation count in section 10:
# "Delegations since last periodic evaluation: <n> / trigger <n>".
COUNT_RE = re.compile(
    r"delegations since last periodic evaluation\s*:\s*(\d+)",
    re.IGNORECASE,
)

VERDICT_WORDS = (
    "keep", "improve", "delete", "create",
)
VERDICT_RE = re.compile(
    r"^\s*[-*]?\s*([A-Za-z][\w-]*)\s*[:\-–—]\s+.*\b("
    + "|".join(VERDICT_WORDS)
    + r")\b(.*)$",
    re.IGNORECASE,
)
TEAM_RE = re.compile(r"\b(team)\b.*\b(task|assign)", re.IGNORECASE)
TEAM_RE_ALT = re.compile(r"\b(assign).*\b(team)\b", re.IGNORECASE)
TRIGGER_RE = re.compile(
    r"\b(next evaluation|next trigger)\b",
    re.IGNORECASE,
)
# Sequence entry: one line in section 9 that declares whether the complete
# panorama existed and the deviation-stopping workflow gates were defined
# by the architect(s) before any code was delegated — or that implementation
# started without them. It must name the panorama AND the gates, plus a
# timing/declaration marker, so a bare mention of either word does not pass.
SEQUENCE_MARKER_RE = re.compile(
    r"\b(before|without|exist|defined)\b",
    re.IGNORECASE,
)


def has_sequence_entry(block):
    for line in block:
        low = line.lower()
        if "panorama" in low and "gate" in low \
                and SEQUENCE_MARKER_RE.search(line):
            return True
    return False


def section9_block(lines):
    """Return the lines of section 9, or None if there is no section 9."""
    start = None
    for i, line in enumerate(lines):
        if SECTION9_RE.match(line):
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


def section_block(lines, section_re):
    """Return the lines of a numbered section, or None if it is missing."""
    start = None
    for i, line in enumerate(lines):
        if section_re.match(line):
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


def main(argv):
    if len(argv) != 2:
        print("usage: validate-evaluation.py <PLAN.md>")
        return 2
    plan_path = Path(argv[1])
    if not plan_path.is_file():
        print(f"FAIL: PLAN.md not found: {plan_path}")
        return 1
    lines = plan_path.read_text(encoding="utf-8", errors="replace").splitlines()
    failures = []

    block = section9_block(lines)
    if block is None:
        print("FAIL: section 9 is missing in PLAN.md")
        return 1

    verdicts = 0
    for line in block:
        match = VERDICT_RE.match(line)
        if match and len(match.group(3).strip()) >= 10:
            verdicts += 1
    if verdicts == 0:
        failures.append(
            "FAIL: no verdict line in section 9 "
            "(need a line naming an agent with a verdict "
            "keep/improve/delete/create and a reason)"
        )

    block_text = "\n".join(block)
    if not (TEAM_RE.search(block_text) or TEAM_RE_ALT.search(block_text)):
        failures.append("FAIL: no team assigned for this task in section 9")
    if not TRIGGER_RE.search(block_text):
        failures.append(
            "FAIL: no trigger for the next evaluation in section 9"
        )
    if not has_sequence_entry(block):
        failures.append(
            "FAIL: no panorama/gates sequence entry in section 9 "
            "(need a line stating whether the complete panorama existed "
            "and the deviation-stopping workflow gates were defined by "
            "the architect(s) before delegating code)"
        )

    # (f) Section 9 records the periodic trigger as a count of delegated tasks.
    trigger_count = None
    trigger_match = TRIGGER_COUNT_RE.search(block_text)
    if trigger_match is None:
        failures.append(
            "FAIL: no periodic trigger count in section 9 "
            "(need a line recording the trigger as a number of delegated "
            "tasks, e.g. 'Next trigger: periodic evaluation after "
            "<n> delegated tasks')"
        )
    else:
        trigger_count = int(trigger_match.group(1))

    # (g) Section 10 records the running delegation count.
    block10 = section_block(lines, SECTION10_RE)
    delegation_count = None
    if block10 is None:
        failures.append("FAIL: section 10 is missing in PLAN.md "
                        "(need the running delegation count there)")
    else:
        count_match = COUNT_RE.search("\n".join(block10))
        if count_match is None:
            failures.append(
                "FAIL: no running delegation count in section 10 "
                "(need a line 'Delegations since last periodic "
                "evaluation: <n> / trigger <n>')"
            )
        else:
            delegation_count = int(count_match.group(1))

    # (h) The evaluation is not due: the count must be below the trigger.
    if trigger_count is not None and delegation_count is not None:
        if delegation_count >= trigger_count:
            failures.append(
                f"FAIL: periodic evaluation is due: {delegation_count} "
                f"delegations since the last evaluation, trigger is "
                f"{trigger_count} — run the periodic evaluation before "
                "the next delegation"
            )

    if failures:
        print("\n".join(failures))
        return 1
    print(f"OK: section 9 present, {verdicts} verdict line(s), "
          "team assigned, next trigger set, sequence entry present, "
          f"periodic trigger {trigger_count} delegated tasks, "
          f"{delegation_count} delegations since last evaluation")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
