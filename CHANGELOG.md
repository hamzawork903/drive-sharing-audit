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
