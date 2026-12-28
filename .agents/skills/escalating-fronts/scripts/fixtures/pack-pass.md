# Evidence pack — auth front

## Synthesis

The auth front implemented login and token refresh against its acceptance criteria.

## Tester evidence

- Command: `npm test -- auth` — exit code: 0
- Failures (literal): none

## Reviewer findings

- High — src/auth/login.js:42 — token expiry not checked on refresh.
- Low — src/auth/login.js:10 — unused import.

## Open checkboxes

- [ ] 4.3 — refresh-token rotation test on the staging host.

## Deviations from the plan

- None — no deviation from the front brief.
