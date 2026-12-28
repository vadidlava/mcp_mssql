# Code review — <change / diff>

## Summary

- Files reviewed: <n>
- Findings: <n> Critical, <n> High, <n> Medium, <n> Low, <n> Nit
- Verdict: Approve | Approve with nits | Request changes | Block

## Findings

Findings sorted Critical → High → Medium → Low → Nit; within a tier by file,
then line. One block per finding, in this exact shape:

### [High] <Category> — <file>:<line>
- Summary: <one line — what is wrong>
- Why: <concrete failure mode in this code — the evidence, not "could be a problem">
- Fix: <concrete change; a diff snippet for Critical/High>
- Repro: <command or steps — required for Critical/High>

### [Low] <Category> — <file>:<line>
- Summary: <one line>
- Why: <concrete failure mode in this code>
- Fix: <concrete change>

State `None at <Tier>` explicitly for every tier with no findings:

- None at Critical
- None at Medium
- None at Nit

## Non-blocking comments

Google labels for comments that are not findings: `Nit:` (minor, author may
ignore), `Optional:` / `Consider:` (a good idea, not required), `FYI:` (no
action expected in this change). Comment on the code, never the developer.

## Good work

- <specific compliment, with why it is good>
