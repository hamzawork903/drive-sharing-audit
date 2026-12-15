---
title: drive-sharing-audit — audit Google Drive sharing across a Workspace domain
description: Find Google Drive files shared with the public, with outside companies, with personal accounts, or with staff who have left. Read-only, self-hosted, open source.
---

# drive-sharing-audit

**Find every file in your Google Workspace Drive that is open to people who should not see it.**

Over the years, staff share files and never unshare them: "anyone with the link"
on a salary sheet, a contract shared to a freelancer's personal Gmail, an agency
still listed on a shared drive two years after the project ended, access still
held by people who left. Nobody goes back and checks.

`drive-sharing-audit` reads your Drive, works out who can actually reach each
file, and writes a report that says so. It is **read-only**: it asks Google only
for metadata scopes and cannot change a sharing setting.

## See a report

**[Open the sample report](demo.html)** — a complete report, generated from
invented data. No real account was involved, and every name in it is made up.

## Set it up

- [Your own Drive](setup-me.md) — an ordinary Google sign-in, about five minutes, no admin rights.
- [A whole Workspace domain](setup-domain.md) — a service account with domain-wide delegation, as a super-admin.

## What it finds

| Base severity | Finding |
|---|---|
| critical | Public and discoverable — anyone on the internet can find it in search |
| high | Anyone with the link can open it |
| high | Published to the web through the Docs editors |
| high | Shared with a personal account (gmail.com, outlook.com and similar) |
| high | Still shared with suspended or deleted staff accounts |
| medium | Shared with everyone at an outside company |
| medium | Shared with a named person or group outside your domain |
| medium | Owned by someone who has left |

Anything granting edit rather than view access is reported one severity band higher.

## Honest limits

It cannot see files owned by **deleted** users, because their Drive is gone
unless the data was transferred at offboarding. **Suspended** users cannot be
impersonated, so their files appear only where a colleague can also see them.
File-level findings inside a shared drive need access to that drive, though
drive *membership* is always read in full. It reads permissions, not content,
so it cannot tell you whether an exposed file is sensitive.

**`me` mode has been run against a real Google account** (15 December 2026),
which found and fixed three bugs. **`domain` mode has not** — the service
account path, domain-wide delegation and shared drives are still unverified.

## Source

[github.com/hamzawork903/drive-sharing-audit](https://github.com/hamzawork903/drive-sharing-audit) — MIT licensed, Node 24+, one runtime dependency.
