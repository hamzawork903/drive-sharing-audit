# Scanning a whole Workspace domain

This needs **super-admin** rights on the Workspace account. It scans every
user's own files and every shared drive.

> These steps have not yet been walked through end to end against a live
> tenant. Treat them as a careful reading of Google's documentation, not as a
> tested recipe, and please open an issue if a step is wrong.

## What it will be able to read

Two scopes, both read-only:

| Scope | Why |
|---|---|
| `https://www.googleapis.com/auth/drive.metadata.readonly` | File metadata and permissions. **Not file content** |
| `https://www.googleapis.com/auth/admin.directory.user.readonly` | The list of accounts, so outsiders can be told from colleagues and departed staff can be spotted |

Both are *restricted* scopes in Google's terms. Restricted scopes trigger
Google's verification and security assessment for apps **distributed to other
organisations**. This tool is self-hosted: you create the Cloud project and the
service account inside your own organisation, so the app is internal and no
verification applies. *(This reading has not been confirmed with Google — if
your Admin console says otherwise, please open an issue.)*

## 1. Create the service account

1. In a Google Cloud project you own, enable **Google Drive API** and
   **Admin SDK API** under **APIs & Services → Library**.
2. **IAM & Admin → Service accounts → Create service account.** No roles are
   needed — this account's power comes from the delegation in step 2, not from
   Cloud IAM.
3. Open the service account, go to **Keys → Add key → Create new key → JSON**,
   and download it.
4. Note the service account's **Client ID** (a long number, on its Details
   page, not the email address).

**The key file is a credential for every account in your domain.** Keep it out
of the repository, out of backups that others can read, and delete it when the
scan is done. `.gitignore` here already excludes `service-account*.json`.

## 2. Grant domain-wide delegation

In the **Admin console** (admin.google.com), as a super-admin:

**Security → Access and data control → API controls → Domain-wide delegation →
Add new.**

- Client ID: the service account's client ID from step 1.
- OAuth scopes, comma separated, exactly:

```
https://www.googleapis.com/auth/drive.metadata.readonly,https://www.googleapis.com/auth/admin.directory.user.readonly
```

Authorise. Changes can take a few minutes to take effect.

## 3. Check it before scanning

```sh
export DRIVE_AUDIT_SERVICE_ACCOUNT_KEY=/secure/path/service-account.json
export DRIVE_AUDIT_ADMIN_SUBJECT=you@yourdomain.com
node dist/cli/main.js doctor
```

This makes one of each call the scanner makes — the domain list, the directory,
shared drives, a drive's members, and one file listing — and prints what
worked. Each failure comes with the setup step that usually causes it, which
matters because Google's own message is often a bare `unauthorized_client`.

Fix anything it reports before running a full scan: a scan that starts with a
broken credential wastes a long run and produces a report full of gaps.

## 4. Run it

```sh
node dist/cli/main.js domain
```

`DRIVE_AUDIT_ADMIN_SUBJECT` must be a **super-admin**. It is the account
impersonated for the directory listing and for reading shared drives as a
domain administrator.

Useful flags:

| Flag | What it does |
|---|---|
| `--concurrency <n>` | Accounts scanned at once. Default 8. Raise it if your project's quota allows and the scan is slow |
| `--units-per-minute <n>` | Quota budget. Default 600,000, about 60% of the usual project allowance |
| `--resume` | Continue the last unfinished scan from the page it stopped on |
| `--redact` | Replace file names with hashes and drop links, for a report you can share |
| `--db <path>` | Where the scan is stored. Defaults to `./drive-audit.sqlite` |

## What it will not reach, and why

- **Deleted accounts.** Their Drive is deleted with them unless the data was
  transferred at offboarding. Nothing is left to list.
- **Suspended accounts.** Google refuses impersonation, so files they own show
  up only where a colleague can also see them. The report counts them as
  skipped and says so.
- **Shared drives the admin is not a member of.** Membership is read for
  *every* drive in the domain, because a domain administrator can do that
  without joining. Listing the *files* inside one needs access to that drive.
  The report states how many drives got which level of coverage.

Adding the scanning account as an organizer of every shared drive would close
that last gap. This version does not do it: it is a write, and read-only is the
whole trust argument. It may appear in a later version as an explicit, logged,
automatically reverted step.

## Afterwards

The scan database and the reports contain file names, owners and email
addresses. They are company data. They never leave the machine that ran the
scan — there is no telemetry — but they should be stored and deleted
accordingly.
