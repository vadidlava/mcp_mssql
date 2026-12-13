# Security checklist (OWASP)

Contents: the 14 Secure Coding Practices categories · OWASP Top 10:2025 ·
the review method.

Source: OWASP Secure Coding Practices Checklist (14 categories; the page
is labelled Draft on the OWASP site) and the OWASP Secure Code Review
Cheat Sheet, both read 2026-12-10. The Top 10:2025 list is final; cite
the edition year — much online material still uses the 2021 numbering.

## Method

Manual review complements SAST/DAST and finds what tools miss. For a diff:
assess its impact on existing controls, new attack vectors, trust
boundaries, new integrations, and whether it regresses security. Then:

1. Map entry points and input validation.
2. Trace data flow: identify sources → follow processing → check sinks
   (database queries, file writes, output rendering, logging, external
   APIs). Validate at each trust boundary.
3. Check authentication and authorisation (distinct checks).
4. Review business logic (state transitions, race conditions,
   transaction atomicity/rollback, resource limits/quotas, authorisation
   at each workflow step, workflow bypass).
5. Review cryptography, error handling and configuration/deployment.

Human review's advantages, per the OWASP cheat sheet: business-logic
flaws, context-specific vulnerabilities, authorisation logic, race
conditions, cryptographic misuse, architecture security.

## The 14 categories — headline checks

1. **Input validation** — all validation server-side on a trusted system;
   classify every data source trusted/untrusted; validate all untrusted
   data (including from databases, file streams, redirects); centralised
   validation routine; allowlist (type/range/length/charset, canonicalise
   first), not denylist; reject on validation failure.
2. **Output encoding** — server-side, standard tested routine per output
   type, contextual encoding (HTML/JS/CSS/URL); sanitise untrusted output
   to SQL/XML/LDAP queries and OS commands.
3. **Authentication and password management** — required for all
   non-public pages/resources, enforced server-side, centralised, fail
   securely; strong salted one-way hashes server-side; do not reveal
   which credential part was wrong; lockout after N failures; MFA for
   high-value accounts; re-authenticate before critical operations;
   secure, short-lived password resets to a pre-registered address;
   change vendor defaults; credentials for external services in a secure
   store, never hardcoded.
4. **Session management** — framework/server controls only; random session
   IDs (≥128 bits entropy), regenerated on login/re-auth and
   periodically; HttpOnly + Secure (+ SameSite) cookies; short inactivity
   timeout; logout fully terminates; no session IDs in URLs, logs or
   errors.
5. **Access control** — a single site-wide authorisation component; deny
   by default / fail securely (including if security configuration is
   unreachable); enforce on *every* request including server-side
   scripts; restrict direct object references, protected URLs, functions,
   data and services to authorised users; least privilege (including
   service accounts); re-validate authorisation on long sessions;
   rate-limit transactions per user/device.
6. **Cryptographic practices** — on a trusted system; protect secrets;
   approved RNG; FIPS 140-2 or equivalent modules; key-management
   policy/process; fail securely. Use authenticated AES, SHA-256+ for
   integrity, strong password hashing (bcrypt/argon2), no hardcoded
   secrets, proper IV/nonce handling, up-to-date libraries; no self-made
   crypto.
7. **Error handling and logging** — no sensitive/system details, session
   IDs or stack traces in error responses; generic messages, custom error
   pages; deny by default; log validation failures, auth attempts
   (especially failures), access-control failures, tampering, invalid or
   expired tokens, exceptions, admin and security-configuration changes,
   TLS/crypto failures; no secrets in logs; central logging routine; log
   integrity (hash).
8. **Data protection** — least privilege; encrypt highly sensitive stored
   data; purge cached/temp copies; no secrets in clear text client-side
   or in GET parameters.
9. **Communication security** — TLS for all sensitive transmission, valid
   certificates, no fallback to insecure.
10. **System configuration** — servers/frameworks latest and patched;
    least-privilege service accounts; remove unnecessary/test code and
    functionality; fail securely on exceptions; secure defaults, no
    debug/verbose errors in production.
11. **Database security** — strongly typed parameterised queries (never
    string-concatenated SQL); lowest-privilege DB credentials, different
    credentials per trust distinction; connection strings encrypted in a
    separate config file on a trusted system, never hardcoded; close
    connections as soon as possible; remove/change default DB passwords
    and accounts.
12. **File management** — authentication before upload; allowlist file
    types by content/header, not extension; do not save uploads in the
    web context; no execution privilege on upload directories; never pass
    user data to dynamic includes/redirects; use index values mapped to
    pre-defined paths, never raw paths; never send an absolute file path
    to the client; scan uploads for malware.
13. **Memory management** — bounds checks, truncate inputs to reasonable
    length, handle NUL termination, explicitly close/free resources on
    all exit paths, overwrite sensitive data in memory at exit,
    non-executable stacks where available, avoid known-vulnerable
    functions.
14. **General coding practices** — use tested managed code / built-in OS
    APIs, never issue OS commands via shells, no user data to dynamic
    execution (`eval` etc.), locking/synchronisation for shared state
    (race conditions), explicitly initialise variables, raise privileges
    as late as possible and drop them as soon as possible, review
    third-party code/libraries for business necessity and safe function,
    update over encrypted channels.

## OWASP Top 10:2025 (awareness/risk ranking, not a complete checklist)

- A01 Broken Access Control (now includes SSRF)
- A02 Security Misconfiguration
- A03 Software Supply Chain Failures (new — expands 2021 A06)
- A04 Cryptographic Failures
- A05 Injection
- A06 Insecure Design
- A07 Authentication Failures
- A08 Software or Data Integrity Failures
- A09 Security Logging & Alerting Failures
- A10 Mishandling of Exceptional Conditions (new — improper error
  handling, failing open)

Use the Top 10 to name the risk class of a finding; use the 14
categories above (and ASVS for deeper verification) as the checklist.
