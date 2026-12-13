# Branching and releases

## Branches

| Branch | Purpose | Direct pushes |
| --- | --- | --- |
| `main` | Released state. Every commit on `main` is a release and is tagged | Forbidden; merge only through a release PR |
| `develop` | Integration of ongoing work | Allowed by maintainers; PRs preferred |
| `feature/<name>` | One change | — |
| `fix/<NNN>-<slug>` | One reported defect, matching its `docs/fixes/fix_<NNN>-<slug>/` folder | — |
| `hotfix/<name>` | Urgent fix branched from `main` | — |

`develop` is the default working branch. `main` only receives merges from `develop` (release) or
from a `hotfix/*` branch.

## Flow

1. Branch `feature/<name>` from `develop`.
2. Open a PR into `develop`. Required checks: `npm run typecheck`, `npm run format:check`,
   `npm test` and `npm run build`.
3. Release: open a PR `develop` -> `main` titled `release vX.Y.Z`.
4. In the release PR, on `develop`: bump `package.json`, update `CHANGELOG.md` and keep every manifest that carries a version on the same number. `main` receives no direct commit.
5. After the merge, create the annotated tag `vX.Y.Z` on the merge commit on `main`, and merge `main` back into `develop` so the released state is not lost.
6. Hotfix: branch `hotfix/<name>` from `main`, PR into `main`, tag a patch release, then merge
   `main` back into `develop`.

## Versioning

Semantic versions in `package.json`; annotated tags (`git tag -a vX.Y.Z -m "vX.Y.Z"`).
`dist/` is never committed: build before publishing or before starting the MCP server.

## Dependencies

Direct dependencies are pinned to exact versions (`save-exact=true` and `engine-strict=true` in
`.npmrc`). Install with `npm ci`; it reproduces `package-lock.json` and fails when it disagrees with
`package.json`.

Upgrading is its own change: `npm install <pkg>@<version>`, then commit `package.json` and
`package-lock.json` together after `npm run typecheck`, `npm test` and `npm run build` pass. Never
run `npm update` as part of unrelated work, and never put `^` or `~` back in `package.json`.

## Defect reports

Every reported defect gets a folder, `docs/fixes/fix_<NNN>-<slug>/`, with a `README.md` based on
`docs/fixes/_template.md` and a row in `docs/fixes/README.md`. The number is sequential and
append-only: never reuse or renumber one, even if the fix is discarded. The commit message is
`fix(fix_<NNN>): <summary>`.

Status moves only forward: `abierto → resuelto → verificado → cerrado`. `cerrado` means the fix
shipped in a tag on `main`, so a release marks the matching folders as closed.

## Release checklist

- [ ] `npm ci`
- [ ] `npm run typecheck`
- [ ] `npm run format:check`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `CHANGELOG.md` updated
- [ ] `package.json` version bumped
- [ ] `docs/fixes/README.md` up to date: every fix in the release is `cerrado` with its `Release`
- [ ] Annotated tag created and pushed
- [ ] `main` merged back into `develop`
