<p align="center">
  <img src="assets/hero.svg" width="880" alt="drive-sharing-audit — a scan sweeping across a grid of files, lighting up the twelve that are reachable from outside">
</p>

<h1 align="center">drive-sharing-audit</h1>

<p align="center">
  <b>Audit Google Drive sharing across a Google Workspace domain.</b><br>
  Public links, external companies, personal accounts, and access still held by people who left.
</p>

<p align="center">
  <b><a href="#the-problem">Why</a></b> ·
  <b><a href="#see-it-work">See it work</a></b> ·
  <b><a href="#quick-start">Quick start</a></b> ·
  <b><a href="#how-it-works">How it works</a></b> ·
  <b><a href="#what-it-finds">What it finds</a></b> ·
  <b><a href="#what-it-does-not-do">Limits</a></b> ·
  <b><a href="#related-work">Related work</a></b>
</p>

<p align="center">
  <img src="assets/badges.svg" alt="MIT licence · Node 24+ · 156 tests passing · read-only · no telemetry" height="22">
</p>

<p align="center">
  <sub>
    <a href="DESIGN.md">Design</a> ·
    <a href="PRIOR-ART.md">Prior art</a> ·
    <a href="docs/setup-me.md">Set up: your Drive</a> ·
    <a href="docs/setup-domain.md">Set up: a domain</a> ·
    <a href="SECURITY.md">Security</a> ·
    <a href="CONTRIBUTING.md">Contributing</a>
  </sub>
</p>

---

## The problem

Over the years, staff share files and never unshare them: "anyone with the link" on a salary sheet, a contract shared to a freelancer's personal Gmail, an agency still listed on a shared drive two years after the project ended, access still held by people who left. Nobody goes back and checks.

**`drive-sharing-audit` reads your Drive, works out who can actually reach each file, and writes a report that says so.**

It is **read-only**. It asks Google only for metadata scopes and cannot change a single sharing setting, by construction — the tool refuses to start if it is handed a credential carrying a scope that could change anything.

## See it work

<img src="assets/scan.svg" alt="A terminal running a domain scan: twelve of 1251 files reachable from outside — four critical, nine high, one medium" width="880">

One command, two files out: a self-contained HTML report that opens offline, and a CSV for the spreadsheet people.

<img src="assets/report.svg" alt="The report: a coverage banner, twelve of 1251 files exposed, four critical, nine high, one medium, and the outside domains they are shared with" width="880">

Every report leads with its own **coverage** — what was scanned, what was skipped, what came back incomplete — before it shows a single number. A count of exposed files means nothing without knowing what the scan could not see.

Severity never relies on colour: each band carries its own word and its own shape, so the report survives colour blindness, printing, and a screenshot pasted into a chat.

> **See it for yourself:** [**open the live sample report**](https://hamzawork903.github.io/drive-sharing-audit/docs/demo.html) — a complete report in your browser, nothing to install. It is generated from invented data by `npm run sample`; no real account was involved, and every name in it is made up. The same file is committed at [`examples/sample-report.html`](examples/sample-report.html).

## Status: `me` mode verified against Google, `domain` mode not yet

> On 15 December 2026 `me` mode was run end to end against a real Google
> account for the first time: sign-in, 69 files read, 47 of them reported as
> reachable from outside. **It found three real bugs that no amount of testing
> against fakes had caught** — they are listed below and all three are fixed.
>
> **`domain` mode has still never been run.** It needs a Google Workspace
> tenant with a super-admin, and nobody has pointed one at this yet. The
> service-account path, domain-wide delegation, directory listing and shared
> drives are all unverified. If you run it, please say what happened — there
> is an issue template for exactly that.

| Step | State |
|---|---|
| Classifier + synthetic test suite | ✅ done |
| Fetch layer, quota budgeting, retries | ✅ done |
| SQLite store, checkpointing, resume | ✅ done |
| Scan orchestration, coverage accounting | ✅ done |
| HTML + CSV report | ✅ done |
| **`me` mode against a real Google account** | ✅ **done — 15 Dec 2026** |
| **`domain` mode against a real Workspace** | ⬜ **not done** |

<details>
<summary><b>What the first real run broke</b></summary>

<br>

Three bugs, none of which a fake could have exposed:

1. **Sign-in never worked on Windows.** The browser was launched through
   `cmd.exe`, where `&` ends a command, so it received the OAuth URL truncated
   at the first parameter and Google answered *"Required parameter is missing:
   response_type"*. Nobody on Windows could have signed in.
2. **Reading your own address failed.** It asked Google's OpenID userinfo
   endpoint, which needs an identity scope this tool deliberately does not
   request. It now asks Drive's own `about.get`, inside the one scope it
   already holds — no extra consent.
3. **A personal account was treated as an organisation.** `me` mode took the
   domain of the signed-in address as "the tenant", so on a `gmail.com`
   account every other Gmail user counted as a colleague. Sharing with a
   friend was invisible. On the test account this hid **18 exposed files and
   14 critical findings** — a silent miss, which is the worst answer this tool
   can give.

A fourth thing was wrong by design rather than by accident: `me` mode tried to
list shared drives, which `drive.metadata.readonly` does not permit. Rather
than widen the scope, `me` mode now states plainly that shared drives are out
of its reach, and the report counts that as incomplete coverage.

</details>

## Quick start

```sh
git clone https://github.com/hamzawork903/drive-sharing-audit
cd drive-sharing-audit
npm install
npm run build
```

Requires Node 24 or newer. One runtime dependency, `google-auth-library` (Apache-2.0); the store uses Node's built-in `node:sqlite`, so there is no native build step.

### Your own Drive

An ordinary Google sign-in, about five minutes, no admin rights. Full steps: [docs/setup-me.md](docs/setup-me.md).

```sh
export DRIVE_AUDIT_OAUTH_CLIENT_ID=...
export DRIVE_AUDIT_OAUTH_CLIENT_SECRET=...
node dist/cli/main.js me
```

### A whole Workspace domain

As a super-admin, with a service account and a domain-wide delegation grant. Full steps: [docs/setup-domain.md](docs/setup-domain.md).

```sh
export DRIVE_AUDIT_SERVICE_ACCOUNT_KEY=/path/to/service-account.json
export DRIVE_AUDIT_ADMIN_SUBJECT=admin@yourdomain.com
node dist/cli/main.js domain
```

### Check the setup before scanning anything

```sh
node dist/cli/main.js doctor
```

It makes one of each call the scanner makes and says which worked, pairing Google's terse failures (`unauthorized_client` can mean four different things) with the setup step that usually causes them.

<details>
<summary><b>Flags</b></summary>

| Flag | What it does |
|---|---|
| `--redact` | Replaces file names with hashes and drops links, for a report you can share |
| `--resume` | Continues the last unfinished scan from the page it stopped on |
| `--scan <id>` | Re-renders the report for an earlier scan, with no new API calls |
| `--out <dir>` | Where the report is written (default `./reports`) |
| `--db <path>` | The SQLite file holding scans (default `./drive-audit.sqlite`) |
| `--max-rows <n>` | Rows in the HTML table; the CSV always has all (default 500) |
| `--concurrency <n>` | How many accounts are scanned at once (default 8) |
| `--units-per-minute <n>` | The Drive quota budget to stay inside (default 600000) |

`--key` and `--admin` set the domain-mode credentials; `--client-id`, `--client-secret`, `--token` and `--no-browser` set the `me`-mode ones. `node dist/cli/main.js --help` prints all of them.

Both scan commands write `scan-<id>.html` and `scan-<id>.csv` into the output directory.

Scopes requested: `drive.metadata.readonly` and `admin.directory.user.readonly`. No file content is ever read. The tool refuses to start if it is handed a credential carrying a scope that could change anything.

</details>

## How it works

<img src="assets/flow.svg" alt="How a scan runs: sign in with read-only scopes, read the directory, read files and their sharing, classify with a pure function, write an HTML and CSV report" width="880">

The classifier is a **pure function** — a file, its permissions and a directory snapshot in, a list of findings out. It makes no network calls, so the part that can be wrong about your files is also the part that is cheapest to test: 34 of the 156 tests are aimed straight at it.

Everything that touches Google is budgeted in Google's own **quota units** rather than call counts, retries with full jitter, and checkpoints its page cursors to SQLite as it goes. A scan that dies at user 400 of 500 resumes mid-listing with `--resume` instead of starting again.

Anything the scan could not read becomes a **coverage note**, never a silent gap. That is the difference between "nothing is exposed" and "I could not see 40 of your accounts", and only one of those is an answer.

## What it finds

| Base severity | Finding | Meaning |
|---|---|---|
| ▲ critical | Public and discoverable | Anyone on the internet can find it in search |
| ■ high | Anyone with the link | Anyone holding the link can open it |
| ■ high | Published to the web | Published through the Docs editors |
| ■ high | Personal account | Shared with gmail.com, outlook.com and similar |
| ■ high | Departed staff access | Still shared with suspended or deleted accounts |
| ● medium | External domain | Shared with everyone at an outside company |
| ● medium | External person | Shared with a named person or group outside your domain |
| ● medium | Owned by departed staff | Owner has left the company |

Anything granting **edit** rather than view access is reported one severity band higher.

## What it does not do

Stated plainly, because a security tool that overstates its coverage is worse than none:

1. **It cannot see files owned by deleted users.** When a Google account is deleted its Drive goes with it unless the data was transferred at offboarding. Those files are gone, not missing.
2. **Suspended users cannot be impersonated**, so files they own are covered only where they also appear in an active colleague's view. The report says how many users could not be scanned.
3. **File-level scanning inside a shared drive needs access to that drive.** Shared drive *membership* is always read in full, for every drive in the domain, because a domain administrator can read it without being a member. File-level findings inside drives you are not a member of are not available. The report states how many drives were covered at which level.
4. **Personal-account detection is a heuristic**, a hand-maintained list of consumer email domains. It will miss some and mislabel others.
5. **It does not read file content**, so it cannot tell you whether an exposed file is sensitive. That is a later stage.
6. **A scan is a point in time.** Sharing can change the second after it finishes. Verify before acting on any finding.

## Questions people actually ask

**How do I find publicly shared files in Google Drive?**
Run `drive-sharing-audit me` for your own Drive, or `domain` for every account in the Workspace. Anything shared with "anyone with the link" or published to the web comes back as a finding, with the file, the owner and a link.

**Can I see which files are shared outside my company?**
Yes — that is the main job. External domains, named outside people, and personal accounts like gmail.com and outlook.com are each reported separately, because they are different problems.

**Does it change or fix the sharing?**
No. It is read-only by construction: it requests metadata scopes only, and refuses to start if handed a credential carrying a scope that could change anything. Fixing is a later stage, and it will always be opt-in.

**Do I need to be a Workspace admin?**
Only for `domain` mode. `me` mode works with an ordinary Google sign-in and covers the Drive of whoever signs in.

**Does it read my files?**
No. It reads permissions, not content — so it can tell you a file is exposed, but not whether it is sensitive.

**Where does my data go?**
Nowhere. Everything stays on the machine that runs the scan; the only network traffic is to Google's APIs. There is no telemetry, and `--redact` replaces file names with hashes so a report can be shared safely.

**Does it cover shared drives?**
Membership of every shared drive in the domain, always. File-level findings inside a shared drive need access to that drive — the report says which drives were covered at which level rather than quietly skipping them.

## Privacy

File names, owners and email addresses are company data. Everything stays on the machine that runs the scan: there is no telemetry and no network traffic except to Google's APIs. Even the badges and figures in this README are drawn from files in this repository — nothing here calls out to a third party either. `--redact` replaces file names with hashes so a report can be shared without leaking them.

## Related work

Checked 9 December 2026 by reading project READMEs and commit histories. No source code was read or run, so this table describes what each project claims.

<details open>
<summary><b>Eight closest projects, and why this one exists anyway</b></summary>

<br>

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

</details>

**The gap:** no maintained, licensed, read-only tool covers both My Drives and shared drives across a whole domain and produces a report a non-admin can read. That is the whole scope of this project.

[PRIOR-ART.md](PRIOR-ART.md) records how deeply each of these was checked, and is honest about where an existing tool is simply better.

## Building

```sh
npm run check    # typecheck, lint, 156 tests
npm run sample   # regenerate examples/sample-report.html
npm run assets   # regenerate the figures in this README
```

The figures above are SVGs generated by [`scripts/assets/`](scripts/assets) — no screenshots to go stale, no image editor, and every number in them comes from the committed sample report.

[DESIGN.md](DESIGN.md) is the long version: why each blocker was solved the way it was, and the five things still unverified against Google.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has the ground rules; the short version is that read-only stays read-only, no real data ever enters this repository, and the test suite never needs credentials.

If you run this against a real tenant, saying what matched the documentation and what did not is the single most useful contribution right now — there is an [issue template](.github/ISSUE_TEMPLATE) for it.

Security issues: [SECURITY.md](SECURITY.md). Please report them privately.

## Licence

MIT. See [LICENSE](LICENSE).
