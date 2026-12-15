# Security

## Reporting a vulnerability

Please report security issues privately through GitHub's
[security advisories](https://github.com/hamzawork903/drive-sharing-audit/security/advisories/new)
rather than in a public issue.

Please include what the problem is, how to reproduce it, and what an attacker
could do with it. You will get an acknowledgement within a week. This is a
spare-time project, so a fix may take longer than that, and you will be told
where it has got to.

**Never include real data in a report** — no file names, addresses, domains or
tokens from a live tenant. Reproduce it with invented data.

## What this tool handles

Running it means handling two kinds of sensitive material.

**Credentials.** A service account key with domain-wide delegation can read
metadata for every file in the domain. A stored OAuth refresh token can read
everything its owner owns. The tool:

- never writes a credential to the scan database, a report or a log;
- stores a refresh token at `0600` in a `0700` directory;
- refuses to start when a credential carries a scope that could change
  anything, rather than trusting itself not to use it.

**Scan output.** The SQLite database and both report formats contain file
names, owners and email addresses. They stay on the machine that ran the scan:
there is no telemetry and no network traffic except to Google's APIs.
`--redact` replaces file names with hashes and drops links, for a report that
can be shared outside the company.

`.gitignore` excludes `*.sqlite`, `reports/` and anything matching
`service-account*.json`, `credentials*.json` and `token*.json`. Check before
you commit anyway.

## Deliberate hardening

- **CSV formula injection.** File names come from the scanned Drive, so they
  are untrusted input. A field starting `=`, `+`, `-` or `@` is prefixed with a
  quote so a spreadsheet does not execute it.
- **HTML escaping.** File names and addresses are escaped before rendering.
  The report loads no external resources and contains no scripts.
- **OAuth loopback.** The sign-in flow binds an ephemeral port on 127.0.0.1 and
  checks the `state` parameter, so another local process cannot complete the
  exchange.

## Scope

In scope: anything that leaks a credential or scan data, lets the tool write to
a Drive, or makes a report misrepresent what was scanned.

Out of scope: weaknesses in Google's APIs, and the documented limits in the
README — a scan being a point in time, deleted accounts being unreachable, and
consumer-domain detection being a heuristic.
