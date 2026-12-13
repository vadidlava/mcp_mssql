# Code review — add login and transfer

## Summary

- Files reviewed: 1
- Findings: 0 Critical, 1 High, 0 Medium, 1 Low, 0 Nit
- Verdict: Request changes

## Findings

### [High] Security — sample.py:2
- Summary: Username concatenated into the SQL query without parameterisation.
- Why: A username containing a quote breaks out of the string literal and runs arbitrary SQL (injection, OWASP A05).
- Fix: Use a parameterised query: `db.execute("SELECT * FROM users WHERE name = ?", (username,))`.
- Repro: Call `login("x' OR '1'='1", "any")` and observe it returns a user row.

### [Low] Readability — sample.py:5
- Summary: Function name `transfer` does not say what is transferred or to whom.
- Why: A reader cannot tell from the name whether this moves money between accounts or debits a single account.
- Fix: Rename to `debit_account(amount)` or add the destination parameter to the name.

- None at Critical
- None at Medium
- None at Nit

## Non-blocking comments

- `Nit:` `transfer` could take the destination as a parameter instead of relying on ambient state.

## Good work

- The `amount > 0` guard in `transfer` rejects negative amounts before any debit.
