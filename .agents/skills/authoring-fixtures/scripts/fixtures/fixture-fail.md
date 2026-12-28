# Fixture — fails its rule in exactly one way

Rule tested: a manifest entry names a fixture that exists and records an
expected result.

This file exists, like the passing case — the single variation is in the
manifest entry that points at it, which records no expected result (see
manifest-missing-result.md). The file itself is the control: only the
manifest entry varies.
