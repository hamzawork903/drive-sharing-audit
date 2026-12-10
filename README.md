# exposure-report

Find every file in your Google Workspace Drive that is open to people who should not see it.

Over the years, staff share files and never unshare them: "anyone with the link" on a salary sheet, a contract shared to a freelancer's personal Gmail, an agency still listed on a shared drive two years after the project ended, access still held by people who left. Nobody goes back and checks.

`exposure-report` reads your Drive, works out who can actually reach each file, and writes a report that says so.

**It is read-only.** It asks Google only for metadata scopes and cannot change a single sharing setting, by construction.

## Status: early, not usable yet

> This repository is at step 1a of its build plan. The classification engine and
> its test suite exist and pass. **Nothing talks to Google yet**, so there is no
> command to run. Do not expect a working tool until v0.1 is tagged.

| Step | State |
|---|---|
| Classifier + synthetic test suite | **done** |
| Google fetch layer, SQLite store, resume | not started |
| `me` mode (your own Drive, OAuth) | not started |
| `domain` mode (whole tenant, service account) | not started |
| HTML + CSV report | not started |

## How it will work

Two modes, one scanner:

| Mode | Auth | Scans | Who can run it |
|---|---|---|---|
| `--mode me` | your own Google sign-in | your own Drive | anyone, in about two minutes |
| `--mode domain` | service account with domain-wide delegation | every user and every shared drive | a Workspace super-admin |

Scopes requested: `drive.metadata.readonly` and `admin.directory.user.readonly`. No file content is ever read.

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

## Building

```sh
npm install
npm run check   # typecheck, lint, tests
```

Requires Node 24+.

## Licence

MIT. See [LICENSE](LICENSE).
