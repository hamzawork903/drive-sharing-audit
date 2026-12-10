# Contributing

Thanks for looking. This is a small project with a narrow scope, and keeping it
narrow is deliberate.

## Before you write code

Open an issue first for anything beyond a fix. The scope is in
[DESIGN.md](DESIGN.md); things left out of v0.1 were left out on purpose.

## Ground rules

1. **Read-only stays read-only.** v0.1 requests metadata scopes only and
   refuses to start with a credential that could change anything. A change
   that weakens that needs a very good reason and a flag that is off by
   default.
2. **No real data, ever.** Every fixture, example and sample report in this
   repository is invented. Never commit a file name, address, domain or
   screenshot from a real tenant — including your own.
3. **Coverage is reported, never hidden.** If the scanner cannot read
   something, it records a note and the report shows it. A clean report that
   quietly skipped half a tenant is worse than no report.
4. **An absent field is "unknown", not "none".** Google omits fields that were
   not asked for. Code that treats a missing permission list as "nobody has
   access" is a bug, however well it tests.

## Running the checks

```sh
npm install
npm run check    # typecheck, lint, tests
npm run sample   # regenerate examples/sample-report.html
```

Node 24 or newer. There is no native build step.

## Tests

The suite runs entirely against fakes: a fake fetcher, a fake Drive API and a
fake clock. That is on purpose — it means anyone can work on this without a
Workspace tenant or a credit card.

New behaviour needs a test that would fail without it. Tests that need network
access, real credentials or a live tenant will not be merged; put that logic
behind an interface and fake the interface.

If you *have* run it against a real tenant, that is the most valuable thing you
can contribute: open an issue saying what matched the documentation and what
did not. Several design decisions are marked *(to verify)* in DESIGN.md and are
waiting for exactly that.

## Commits and branches

- `main` always works. Branch, then open a pull request.
- Write commit messages that say *why*, not just what.
- Update `CHANGELOG.md` under "Unreleased".

## Licence

By contributing you agree your work is published under the MIT licence in
[LICENSE](LICENSE). Dependencies must be MIT, Apache-2.0 or BSD.
