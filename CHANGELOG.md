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
