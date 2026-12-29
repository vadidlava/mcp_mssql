# Code review — add login and transfer

## Summary

- Files reviewed: 1
- Findings: 0 Critical, 1 High, 0 Medium, 0 Low, 0 Nit
- Verdict: Request changes

## Findings

### Error handling — sample.py:2
- Summary: Username concatenated into the SQL query without parameterisation.
- Why: A username containing a quote breaks out of the string literal and runs arbitrary SQL (injection, OWASP A05).
- Fix: Use a parameterised query: `db.execute("SELECT * FROM users WHERE name = ?", (username,))`.
- Repro: Call `login("x' OR '1'='1", "any")` and observe it returns a user row.

- None at Critical
- None at Medium
- None at Low
- None at Nit

## Non-blocking comments

- None.

## Good work

- The `amount > 0` guard in `transfer` rejects negative amounts before any debit.
