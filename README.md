# exposure-report

Find every file in your Google Workspace Drive that is open to people who should not see it.

Over the years, staff share files and never unshare them: "anyone with the link" on a salary sheet, a contract shared to a freelancer's personal Gmail, an agency still listed on a shared drive two years after the project ended, access still held by people who left. Nobody goes back and checks.

`exposure-report` reads your Drive, works out who can actually reach each file, and writes a report that says so.

**It is read-only.** It asks Google only for metadata scopes and cannot change a single sharing setting, by construction.

## Status: code complete, not yet verified against Google

> Every part of v0.1 is written and tested: the classifier, the fetch layer,
> the scan orchestrator, the store, both auth modes and the report.
> **It has never been run against Google's live API.** The whole test suite
> runs against fakes, by design, so the project can be built without a
> Workspace tenant — but that means nothing here is confirmed against the real
> thing yet. Treat v0.1 as unverified until it has been run on a real account
> and this notice is removed.

| Step | State |
|---|---|
| Classifier + synthetic test suite | done |
| Fetch layer, quota budgeting, retries | done |
| SQLite store, checkpointing, resume | done |
| Scan orchestration, coverage accounting | done |
| HTML + CSV report | done |
| `me` and `domain` auth | done |
| **Run against a real Google account** | **not done** |

See [examples/sample-report.html](examples/sample-report.html) for what the
report looks like. It is generated from synthetic data by `npm run sample`.

## Using it

```sh
npm install
npm run build
```

**Your own Drive**, with an ordinary Google sign-in — about five minutes, no
admin rights. Full steps: [docs/setup-me.md](docs/setup-me.md).

```sh
export EXPOSURE_OAUTH_CLIENT_ID=...
export EXPOSURE_OAUTH_CLIENT_SECRET=...
node dist/cli/main.js me
```

**A whole Workspace domain**, as a super-admin. Full steps, including the
domain-wide delegation grant: [docs/setup-domain.md](docs/setup-domain.md).

```sh
export EXPOSURE_SERVICE_ACCOUNT_KEY=/path/to/service-account.json
export EXPOSURE_ADMIN_SUBJECT=admin@yourdomain.com
node dist/cli/main.js domain
```

Before a first scan, check the credentials without scanning anything:

```sh
node dist/cli/main.js doctor
```

It makes one of each call the scanner makes and says which worked, pairing
Google's terse failures (`unauthorized_client` can mean four different things)
with the setup step that usually causes them.

Both scan commands write `scan-<id>.html` and `scan-<id>.csv` into `./reports`. Add `--redact`
to replace file names with hashes and drop links, for a report you can share.
`--resume` continues an interrupted scan from the page it stopped on.

Scopes requested: `drive.metadata.readonly` and `admin.directory.user.readonly`.
No file content is ever read. The tool refuses to start if it is handed a
credential carrying a scope that could change anything.

## What it looks for

| Finding | Meaning |
|---|---|
| Public and discoverable | Anyone on the internet can find it in search |
| Anyone with the link | Anyone holding the link can open it |
| Published to the web | Published through the Docs editors |
| External domain | Shared with everyone at an outside company |
| External person | Shared with a named person or group outside your domain |
| Personal account | Shared with gmail.com, outlook.com and similar |
| Departed staff access | Still shared with suspended or deleted accounts |
| Owned by departed staff | Owner has left the company |

Anything granting edit rather than view access is reported one severity band higher.

## What it does not do

Stated plainly, because a security tool that overstates its coverage is worse than none:

1. **It cannot see files owned by deleted users.** When a Google account is deleted its Drive goes with it unless the data was transferred at offboarding. Those files are gone, not missing.
2. **Suspended users cannot be impersonated**, so files they own are covered only where they also appear in an active colleague's view. The report says how many users could not be scanned.
3. **File-level scanning inside a shared drive needs access to that drive.** Shared drive *membership* is always read in full, for every drive in the domain, because a domain administrator can read it without being a member. File-level findings inside drives you are not a member of are not available. The report states how many drives were covered at which level.
4. **Personal-account detection is a heuristic**, a hand-maintained list of consumer email domains. It will miss some and mislabel others.
5. **It does not read file content**, so it cannot tell you whether an exposed file is sensitive. That is a later stage.
6. **A scan is a point in time.** Sharing can change the second after it finishes. Verify before acting on any finding.

Every report leads with its own coverage — what was scanned, what was skipped, and what came back incomplete — before it shows a single number.

## Privacy

File names, owners and email addresses are company data. Everything stays on the machine that runs the scan: there is no telemetry and no network traffic except to Google's APIs. A `--redact` flag replaces file names with hashes so a report can be shared without leaking them.

## Related work

Checked 9 December 2026 by reading project READMEs and commit histories. No source code was read or run, so this table describes what each project claims.

| Project | Licence | Covers | Why this project exists anyway |
|---|---|---|---|
| [GAM / GAMADV-XTD3](https://github.com/taers232c/GAMADV-XTD3) | Apache-2.0 | Everything, domain-wide | The serious competitor, and genuinely better for an expert who wants raw data. It is a command-line admin toolkit that outputs CSV: no report, no severity, no coverage statement, no fix workflow. This project aims at one job with a readable answer |
| [HeadspaceMeditation/gdrive-audit](https://github.com/HeadspaceMeditation/gdrive-audit) | **none** | All users' My Drives | The closest ancestor. Archived September 2023, unlicensed, CSV only, shared drives explicitly unimplemented |
| [ripeart/Shared-Drive-Audit](https://github.com/ripeart/Shared-Drive-Audit) | **none** | Shared drives only | Unlicensed, last touched April 2025, Markdown to stdout. Requests the full `drive` scope while describing itself as read-only |
| [popstas/google-drive-access](https://github.com/popstas/google-drive-access) | MIT | One shared drive | Actively maintained and tested, but single-drive, built around one company's workflow, and it writes — it can make files public |
| [Primus-Izzy/Guardian_for_Drive](https://github.com/Primus-Izzy/Guardian_for_Drive) | MIT | One user's My Drive or folder | Apps Script add-on, 100–2000 files, no undo on its fixes. Not a domain tool |
| [writer/aperio](https://github.com/writer/aperio) | MIT | SaaS posture, Gmail settings, OAuth grants | A different product: SaaS security posture management. Its README does not describe a file-level Drive permission inventory |
| Google File exposure report | n/a | Domain-wide | Built in, and good — but only on the top editions (Enterprise Plus and similar). Most small companies are on Business Starter, Standard or Plus and cannot have it |
| Metomic, DoControl, Nightfall, Nira, Polymer | commercial | Domain-wide, with fixes | Capable and supported. They are also a sales call, a subscription, and your file index on someone else's servers |

**The gap:** no maintained, licensed, read-only tool covers both My Drives and shared drives across a whole domain and produces a report a non-admin can read. That is the whole scope of this project.

[PRIOR-ART.md](PRIOR-ART.md) records how deeply each of these was checked, and
is honest about where an existing tool is simply better.

## Building

```sh
npm install
npm run check    # typecheck, lint, 134 tests
npm run sample   # regenerate examples/sample-report.html
```

Requires Node 24+. The only runtime dependency is `google-auth-library`
(Apache-2.0); the store uses Node's built-in `node:sqlite`, so there is no
native build step.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has the ground rules; the short version is
that read-only stays read-only, no real data ever enters this repository, and
the test suite never needs credentials.

If you run this against a real tenant, saying what matched the documentation
and what did not is the single most useful contribution right now — there is an
issue template for it.

Security issues: [SECURITY.md](SECURITY.md). Please report them privately.

## Licence

MIT. See [LICENSE](LICENSE).
