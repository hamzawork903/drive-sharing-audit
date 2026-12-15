# Releasing

## The gate

**This package is not published to npm yet, and `"private": true` in
`package.json` is what stops it.** That flag is deliberate, not an oversight.

Publishing turns

```sh
git clone … && npm install && npm run build && node dist/cli/main.js me
```

into

```sh
npx drive-sharing-audit domain
```

which is the point of publishing, and also the risk. Today the barrier is high
enough that nobody reaches a scan without reading the README, where the second
heading says this has never been run against Google's live API. `npx` removes
the reading. The first person to run it could be pointing a service account
with domain-wide delegation at a company's entire Drive, and that would be the
first time this code has ever met the real API.

The tool is read-only by construction and the test suite is thorough. But
"tested against fakes" and "has run once against Google" are different claims,
and only one of them is true.

**Remove `"private": true` when, and not before:**

1. A real scan has run against a real Google account, in either mode.
2. The five open verifications in [DESIGN.md](DESIGN.md) section 10 are
   answered, or narrowed and written down honestly.
3. The "not yet verified against Google" notice has come out of the README
   because it is no longer true.

That release is **v0.2.0**, not v0.1.0: the first published version should be
one that has worked.

## Cutting a version

1. `npm run check` — typecheck, lint, the whole suite.
2. Update `CHANGELOG.md`: move `Unreleased` into a dated version heading.
3. Bump `version` in `package.json`. `npm install --package-lock-only` to match
   the lockfile.
4. Regenerate anything that quotes a number: `npm run sample`, `npm run assets`.
   The badge strip carries the test count.
5. Commit, open a pull request, merge.
6. Tag: `git tag -a vX.Y.Z -m "…" && git push origin vX.Y.Z`.
7. Write the release notes on GitHub against that tag. Say plainly what is
   verified and what is not.

## Publishing to npm, once the gate is open

```sh
npm whoami              # confirm the right account
npm publish --dry-run   # read the file list before it is permanent
npm publish
```

`prepublishOnly` runs the full check and a clean build first, so a stale or
broken `dist/` cannot be published. `files` in `package.json` whitelists what
ships: `dist`, the README and the licence. Nothing else — no tests, no
fixtures, no scripts.

A published version number can never be reused, and unpublishing is restricted
after 72 hours. Read the `--dry-run` output.
