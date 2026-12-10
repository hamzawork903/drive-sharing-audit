# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Classification engine: a pure function from a file, its permissions and a
  directory snapshot to a list of findings, covering public links, discoverable
  public files, published-to-web, external domains, external people, personal
  accounts, departed-staff access and departed owners.
- Severity banding, with edit access escalating a finding one band.
- Shared drive membership classification, separate from file-level findings.
- Synthetic fixture suite: 32 tests, no Google credentials required.
- Project scaffolding: TypeScript, vitest, eslint, CI with a gitleaks job.
- Google fetch layer: quota budgeting in Google's quota units, exponential
  backoff with full jitter, pinned field masks, pagination that reports the
  token which produced each page so a scan can resume mid-listing.
- Scan store on Node's built-in `node:sqlite`: files, findings, per-user state,
  page cursors and coverage notes. No native build step, no new dependency.
- Scan orchestration: directory pass, per-user owned-files pass restricted to
  `'me' in owners` so nothing is double counted, and a shared-drive pass that
  reads membership for every drive in the tenant and files for the drives it
  can see. Failures become coverage notes rather than silent gaps.
- Reports: a self-contained HTML file that leads with what the scan could not
  see, and a CSV of every finding with a guard against spreadsheet formula
  injection from file names.
- `me` mode (loopback OAuth, state-checked) and `domain` mode (service account
  with domain-wide delegation), sharing one scanner.
- A read-only guard that refuses to start when handed a credential carrying a
  scope that could change anything.
- `npm run sample` regenerates `examples/sample-report.html` from synthetic data.
- `PRIOR-ART.md`, setup guides for both modes, `CONTRIBUTING.md`, `SECURITY.md`
  and issue templates, including one asking for real-tenant verification.

- `doctor`: makes one of each call the scanner makes and reports what is
  reachable, pairing Google's terse failures with the setup step that causes
  them. Setup is the hardest part of running this, and `unauthorized_client`
  alone can mean four different mistakes.

### Fixed

- `report` with no `--scan` looked only for *unfinished* scans, so it could
  never find a completed one.
- Reporting on a scan id that is not in the database rendered an empty report
  rather than failing. An empty report reads as "nothing is exposed", which is
  the one thing this tool must never say without having looked.
- The report recorded "complete" or "interrupted" in the field meant for the
  scan mode. It now carries the real mode and a separate interrupted flag, and
  an unfinished scan counts as partial coverage.
