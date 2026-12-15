# Design: Google Drive Sharing & Exposure Auditor (idea 5, v0.1)

**Date:** 9 December 2026
**Status:** design complete, Phase 1 checks reduced to a short list (section 10). Not yet built.
This file is the engineering design: every blocker found in review, the research done on it, and the decision taken.

## Evidence key

Every factual claim below carries one of these:

- **[docs]** — read on Google's official API reference or guide pages
- **[repo]** — read on the project's GitHub README / commit history (no source code read)
- **[report]** — third-party documentation or a public bug report, not Google's own
- **[assumed]** — reasoned, not verified. Must be settled in Phase 1.

No competitor code was read or run. No Google API call has been made yet.

---

## 1. What changed after research

Two findings change the plan:

1. **The "leavers' files" feature as originally written does not work.** Suspended users cannot be impersonated through domain-wide delegation **[report]**, and deleted users' Drives no longer exist. The feature has to be rebuilt around a different signal (section 4, B7) — one that is actually more useful and still read-only.
2. **Shared drives cannot be scanned file-by-file without membership**, but their *membership lists* can be read domain-wide by an admin with no membership at all **[docs]**. That splits shared-drive coverage into a complete part and a partial part, and the README has to say which is which.

Everything else resolved cleanly, and two problems the review raised turned out to have cheap fixes (B1, B2).

## 2. Prior art, checked

Searched GitHub for Drive sharing/permission auditors and read the repo pages **[repo]**:

| Project | Domain-wide? | Coverage | Output | Licence | Last commit | Verdict |
|---|---|---|---|---|---|---|
| `HeadspaceMeditation/gdrive-audit` | Yes (service account + DWD) | All users' My Drives. "Team drive support not fully implemented" | CSV | **None** | Jul 2023, **archived** Sep 2023 | Closest ancestor. Dead, unlicensed, no shared drives, no report |
| `ripeart/Shared-Drive-Audit` | Yes (DWD) | Shared drives only | Markdown to stdout | **None** | Apr 2025, 5 commits | Narrow, unlicensed, stale. Requests the full `drive` scope despite claiming read-only |
| `popstas/google-drive-access` | No | One shared drive | YAML + CSV | MIT | Nov 2026, active, has tests | Active but single-drive, company-specific, and it *writes* (can make files public) |
| `Primus-Izzy/Guardian_for_Drive` | No (runs as signed-in user) | My Drive / one folder, 100–2000 files | Sheet + email | MIT | Dec 2026, 4 commits | Apps Script add-on. Caps out well below company scale. No undo |
| `writer/aperio` | OAuth connector | SaaS posture settings, Gmail, OAuth grants. README does **not** describe file-level Drive exposure | Console + SIEM | MIT | Aug 2026 | Different product (SSPM). Not a file inventory |
| GAM / GAMADV-XTD3 | Yes | Everything | Raw CSV | Apache-2.0 | Active | The real competitor. Expert tool, no report, no fix workflow |

One repo found in search results, `FabriceFx/gdrive-shares-audit`, **404s** — gone, renamed or private. Treat the search snippet describing it as unverifiable.

**The gap is real but narrower than the idea file implies.** Nobody ships a maintained, licensed, read-only tool covering *both* My Drives and shared drives across a domain with a report a non-admin can read. Every star count above is between 0 and 11, so this is an under-served need, not a crowded one — but it is also not a need people are loudly searching for. Position accordingly.

## 3. Architecture

```
  Admin console: DWD grant ──┐
                             ▼
  ┌───────────────────────────────────────────────┐
  │ auth: service account (DWD)  OR  user OAuth    │  ← two modes, one scanner
  └───────────────────────┬───────────────────────┘
                          ▼
  ┌──────────────┐   ┌──────────────┐   ┌──────────────────┐
  │ directory    │   │ my-drive     │   │ shared-drive     │
  │ pass         │──▶│ pass         │   │ pass             │
  │ users.list   │   │ per user,    │   │ drives.list      │
  │ (+suspended, │   │ owned files  │   │ (domain admin)   │
  │  +deleted)   │   │ only         │   │ + members        │
  └──────┬───────┘   └──────┬───────┘   └────────┬─────────┘
         │                  │                    │
         └──────────────────┴────────────────────┘
                          ▼
              ┌───────────────────────┐
              │ SQLite: files,        │  ← checkpointed, resumable
              │ permissions, users,   │
              │ scans, page_cursors   │
              └──────────┬────────────┘
                         ▼
              ┌───────────────────────┐
              │ classifier (pure fn)  │  ← no I/O, fully unit-testable
              └──────────┬────────────┘
                         ▼
                 HTML report + CSV
```

The classifier is a pure function from `(file, permissions[], directory snapshot)` to findings. All the Google-specific mess stays in the fetch layer. This is what makes the project testable without a Workspace tenant (section 6).

**Stack:** TypeScript / Node 20+, `googleapis` official client (Apache-2.0), `better-sqlite3`, no web framework in v0.1. HTML report rendered from a single template with inlined CSS — one self-contained file, no CDN, opens offline.

## 4. Blockers, research, decisions

### B1. Duplicate counting across users

**Problem.** `files.list` with the default `corpora=user` returns "files owned by or shared to the user" **[docs]**. A file shared with 10 people appears 10 times. The headline number — the thing the whole project rests on — would be inflated several-fold.

**Decision.** When impersonating a user, query `q: "'me' in owners and trashed = false"`. Every My Drive file is then returned exactly once, by its owner. Dedupe by `file.id` in SQLite anyway as a safety net (`INSERT OR REPLACE` on primary key).

**Consequence.** Files owned by *nobody we can impersonate* are invisible to this pass — see B7. Trashed files are excluded by default; `files.list` includes them otherwise **[docs]**. Add `--include-trashed` for completeness, off by default (a trashed file's sharing still works, so this matters more than it sounds; document it).

### B2. Per-file permission calls would make scans unaffordable

**Problem.** The review assumed we might need one `permissions.list` call per file. At company scale that is millions of calls.

**Research.** The File resource's `permissions[]` field is "only available if the requesting user can share the file. **Not populated for items in shared drives**" **[docs]**. So:

- **My Drive:** the impersonated user is the owner and can share, so `permissions[]` comes back inline in the list response. **One list call per 1,000 files, zero per-file calls.** This blocker does not exist for My Drive.
- **Shared drives:** `permissions[]` is never populated, so per-file calls would be needed — except that the File resource carries `hasAugmentedPermissions`: "whether there are permissions directly on this file. Only populated for items in shared drives" **[docs]**. Files without direct permissions inherit from the drive, whose permissions we already have.

**Decision.** Fetch per-file permissions **only** for shared-drive files where `hasAugmentedPermissions == true`. In a typical tenant that is a small minority of files. Inherited access is attributed from the drive's own member list.

**Fallback.** If a My Drive file has `shared == true` but `permissions` is absent (possible if admin sharing restrictions remove `canShare`), fall back to `permissions.list` for that file and count the fallbacks in the scan summary. If fallbacks exceed a threshold, the report says the scan was degraded rather than silently under-reporting.

**Field mask.** `permissions.list` returns only `id, type, kind, role` by default — `allowFileDiscovery`, `emailAddress`, `domain`, `expirationTime`, `permissionDetails` must be named explicitly in `fields` **[docs]**. Getting this wrong means silently never detecting public-and-discoverable files. Pin the field mask in one constant with a comment saying exactly this.

### B3. Shared drives cannot be enumerated by a non-member

**Problem.** An admin is not automatically a member of every shared drive. `files.list` has no domain-admin override, and `corpora` has no value that returns the whole organisation's files — every corpus is scoped to what the calling user can see **[docs]**.

**Research.** `permissions.list` accepts `useDomainAdminAccess=true`, granted only when "the file ID parameter refers to a **shared drive**" and "the requester is an administrator of the domain to which the shared drive belongs" **[docs]**. `drives.list` takes the same flag. So a domain admin can enumerate **every shared drive and every member of it**, with no membership and no writes — but cannot list the *files* inside one they are not a member of.

**Decision: split shared-drive coverage into two tiers, and label them in the report.**

- **Tier A (complete, read-only, no membership):** every shared drive in the domain, its name, and its full member list with roles — including external members and `domain`-type grants. This is where most shared-drive exposure actually lives: an external agency added as a member of a drive is a bigger finding than one stray file.
- **Tier B (partial):** file-level findings inside shared drives, available only for drives the scanning account can already see. The report states "N of M shared drives scanned at file level" on the front page.

**Rejected:** temporarily adding the scanning account as an organizer of every shared drive to reach Tier B everywhere. It is a write, it is invasive, and it breaks the read-only promise that is the project's main trust argument. Offer it in stage 3 as an explicit, logged, opt-in, auto-reverted step — never in v0.1.

**Also:** `files.list` across multiple drives can return `incompleteSearch` **[docs]**. Surface it; never present a partial result as a complete count.

### B4. "Published to the web" — thought undetectable, actually detectable

**Problem.** The idea file records this as a probable permanent limitation, sourced from an admin forum.

**Research.** Two independent routes exist:

1. The Revisions resource carries `published`, `publishedAuto`, `publishedOutsideDomain` and `publishedLink`; `publishedOutsideDomain` "indicates whether the revision is accessible by anyone or restricted to users of the domain" **[docs]**.
2. `permissions.list` takes `includePermissionsForView`, where "only `published` is supported" **[docs]** — i.e. the published view's permissions can be requested directly.

**Caveat.** An open Google issue (555109596) reports `revisions.list` returning an **empty list for Docs, Sheets and Slides** under the `drive.metadata.readonly` scope, while `drive.readonly` works **[report]**. Unconfirmed, still open.

**Decision.** Primary route is `includePermissionsForView=published`, which keeps the narrow scope. If Phase 1 shows it does not surface published state, offer `--deep` which requests `drive.readonly` and uses revisions, with the cost stated (one extra call per Docs-editor file). Either way the README stops claiming this is undetectable.

### B5. Scopes, and whether Google verification is needed

**Decision for v0.1 (read-only):**

| Scope | Why |
|---|---|
| `admin.directory.user.readonly` | enumerate users, including suspended and deleted |
| `drive.metadata.readonly` | file metadata and permissions, no file content ever |

Both are **restricted** scopes **[docs]**. Restricted scopes trigger Google's verification and CASA security assessment **only for apps distributed to other people's tenants**. This tool is self-hosted: the admin creates their own Cloud project and their own service account, so the app is internal to their own organisation and no verification applies **[assumed — confirm in Phase 1]**. That is a genuine advantage over Marketplace apps and belongs in the README.

Never request `drive` (full) in v0.1. `ripeart/Shared-Drive-Audit` claims read-only while asking for the full scope **[repo]**; do not repeat that. Write scopes appear in stage 3 only, behind a flag, and the tool refuses to start with a write scope unless `--allow-writes` is passed.

### B6. Rate limits and runtime

**Research [docs / report].** Current model: **1,000,000 quota units per minute per project**, **325,000 units per minute per user per project**. A list call costs ~100 units, a metadata get ~5. Projects created before the 2026 cutover may still be on the legacy 20,000-calls-per-100-seconds model; sources disagree on the exact date **[report]**, so detect empirically rather than assume.

Per-user allowances are separate per impersonated user, but all share the one project pool **[assumed]**. The project pool is therefore the binding constraint and sets the concurrency ceiling.

**Decision.**
- Token-bucket limiter sized in *units*, not calls, with a configurable project budget defaulting to 60% of 1M/min.
- Concurrency across impersonated users: default 8, configurable.
- `403 userRateLimitExceeded` and `429` → exponential backoff with full jitter, max 5 retries, then park that user and continue; parked users are retried at the end and listed in the scan summary.
- Page tokens checkpointed to SQLite after every page, so `--resume` restarts mid-user, not mid-tenant.
- Back-of-envelope: at 1,000 files per list call, a 1-million-file tenant is ~1,000 list calls for My Drive, well inside one minute of budget. **Runtime is dominated by per-user round trips and the shared-drive augmented-permission calls, not by file count.** Measure before optimising.

### B7. "Leavers' files" — the feature has to be redesigned

**Problem.** The original design says: list suspended and removed users, then list their files. Neither half works.

**Research.**
- Impersonating a **suspended** user through DWD **fails**; TruffleHog's scanner documents "User is suspended" as an error case and skips those users **[report]**. Not confirmed in Google's own docs — Phase 1 item 1.
- A **deleted** user's Drive is deleted with them unless the data was transferred at offboarding. There is nothing left to list.

**Decision — invert the query.** Instead of asking "what do leavers own?", ask "**where do leavers still have access?**", which is answerable, read-only, and arguably the better question:

1. Build a directory snapshot from `users.list` with `showDeleted=true` and suspended users included → the set of departed identities.
2. During the normal My Drive and shared-drive passes, match every permission's `emailAddress` against that set.
3. Report **"files still shared with departed staff"** and **"shared drives still listing departed members"** — both complete, both actionable, both fixable in stage 3 by removing one permission.

For ownership, state the limit plainly: files owned by suspended users are reachable only where they also appear in an active user's view; files of deleted users whose data was not transferred are gone. Report **"orphaned/unreachable: N users could not be scanned"** as an explicit scan-coverage line rather than quietly omitting them.

**Secondary signal.** Files owned by a suspended user that are shared to an active user *do* appear, with `owners[]` naming the suspended account. Those get flagged "owned by departed staff (partial coverage)".

### B8. No Workspace tenant to develop against

**Problem.** A Workspace trial is 14 days, up to 10 users, requires a payment method up front and charges immediately for a domain **[report]**. That is not a development environment, and it is a hard gate on writing a single line of working code.

**Decision — four-tier test strategy, in build order:**

1. **Fixture tests (bulk of the suite).** Hand-written synthetic JSON matching the documented response shapes, covering every category in section 5 plus the nasty ones: inherited vs direct permissions, `allowFileDiscovery` true/false, `domain` type for own vs other domain, shared-drive file with and without `hasAugmentedPermissions`, missing `permissions[]`, `incompleteSearch`, empty revisions. The classifier is a pure function, so this covers the part that can actually be wrong. Runs in CI with no Google account. **All fixtures synthetic — no real file names, emails or domains** (CLAUDE.md rule 4).
2. **Fake API server.** An in-process HTTP stub implementing the handful of endpoints, including pagination, 403 rate-limit responses and 429s, to test the fetch layer, backoff, checkpointing and `--resume`.
3. **Single-user OAuth mode against the author's own personal Google account**, seeded with ~50 synthetic files covering every category. Free, no admin, proves the pipeline end-to-end against the real API.
4. **One 14-day trial tenant, once, late in stage 1**, with a seeding script that creates the users, drives and sharing states in minutes. Verifies only what tiers 1–3 cannot: DWD itself, suspended-user impersonation behaviour (B7), domain-admin shared-drive access (B3), and published-to-web (B4). Then cancel.

### B9. Nobody can try it — the adoption and demo barrier

**Problem.** As scoped, first contact requires a Cloud project, a service account, a DWD grant and super-admin rights. That is a wall in front of every potential user, and it also means the author cannot demo the tool to anyone.

**Decision. Ship two modes in v0.1, same scanner, same classifier, same report:**

| Mode | Auth | Scope of scan | Who can run it |
|---|---|---|---|
| `--mode me` | user OAuth, consent screen | the signed-in user's own Drive | anyone, in ~2 minutes |
| `--mode domain` | service account + DWD | every user and shared drive | super-admin |

`me` mode costs roughly a day of work because the only difference is how a credential is obtained and which users are iterated. It makes the project testable (B8 tier 3), demoable, and gives the launch post something a reader can act on immediately instead of a 20-minute setup they will not do. It is also the honest answer to "do I trust this with domain-wide access?" — run it on yourself first.

### B10. Corrections to claims in the idea file

The idea file overclaims in two places. Per CLAUDE.md ("no overclaiming"), fix before any README is written:

1. **"Audit and investigation tool — all editions."** Wrong. The audit log *pages* are broadly available; the **security investigation tool**, which is the one that acts on Drive files, is top-edition only. Split the row.
2. **"Safe bulk fixes — Google: No."** Wrong. The investigation tool does bulk Drive remediation on top editions. The honest row is "top editions only". The pitch survives intact, because the argument is about the editions underneath.

Also drop "Google" and "Drive" from the leading project name — Google brand guidelines, and it boxes the project in before OneDrive arrives in stage 5. Working name: **`exposed`**, subtitle "sharing exposure reports for Google Workspace".

## 5. Classification rules

Derived from the permission model **[docs]**: `type` ∈ {user, group, domain, anyone}; `role` ∈ {owner, organizer, fileOrganizer, writer, commenter, reader}; `allowFileDiscovery` applies only to `domain` and `anyone`, and `true` means the item surfaces in search for that audience rather than needing the link.

| Finding | Rule | Severity |
|---|---|---|
| Public and discoverable | `type=anyone` and `allowFileDiscovery=true` | critical |
| Anyone with the link | `type=anyone` and `allowFileDiscovery=false` | high |
| Public with edit rights | `type=anyone` and role ∈ {writer, fileOrganizer, organizer} | critical |
| Published to the web | published view present, or revision `published=true` | high if `publishedOutsideDomain` |
| External domain grant | `type=domain`, domain ∉ tenant domains | high if `allowFileDiscovery` |
| External individual | `type=user/group`, email domain ∉ tenant domains | medium |
| Personal account | external email on a consumer-domain list | high |
| Departed staff retain access | grantee ∈ suspended/deleted directory set | high |
| External edit access | any external grantee with a write role | raise one level |
| Shared drive, external member | drive-level `permissions.list` grantee is external | high |

**Tenant domains** come from the directory, not a flag — primary plus all secondary and alias domains. Getting this wrong misclassifies an entire company as external.

**Personal-account list** is a vendored, dated file of consumer email domains with its source recorded, not a regex. State in the README that it is a heuristic and will both miss and over-match.

**No risk score in v0.1.** Severity bands only. A single invented number invites argument and is impossible to defend; bands map directly onto the fix actions in stage 3. (This answers one of the open questions in the idea file.)

## 6. v0.1 scope, final

**In.** Both auth modes (B9). My Drive for all owned files, deduped (B1), with inline permissions (B2). Shared drives: full domain-wide inventory and membership (B3 Tier A), file-level where visible (Tier B). Departed-staff access (B7). Published-to-web (B4). Classification per section 5. Self-contained HTML report + CSV export. SQLite store, resumable (B6). Docker and `npx` entry points. Read-only, enforced by scope.

**Out.** Any write. Content inspection. Scheduling and alerts. Web UI. Any app other than Google Drive. Risk scores.

**Report front page, in order:** scan coverage first (users scanned / skipped, drives at Tier A vs Tier B, degraded-fallback count, `incompleteSearch` flags), then the headline counts, then top external domains, then the findings table sorted by severity. **Coverage before numbers** — a report that hides what it could not see is worse than no report, and this is the one design decision that separates the project from a script.

## 7. Build plan

| Step | Ships | Est. at 8 h/wk |
|---|---|---|
| 0 | Phase 1 checks (section 10), README first screen, PRIOR-ART.md with the table in section 2 | 1 wk |
| 1a | Classifier + fixture suite (B8 tier 1). No network code at all | 1 wk |
| 1b | Fetch layer, fake-API tests, SQLite, resume (B8 tier 2, B6) | 1 wk |
| 1c | `me` mode end-to-end against the author's own Drive, HTML + CSV (B9, B8 tier 3) | 1 wk |
| 1d | `domain` mode, shared drives, departed staff; trial-tenant verification (B3, B7, B8 tier 4). **Go public** | 1.5 wks |
| 2 | Scheduled scans, diff since last scan, Slack/email alerts | 3 wks |
| 3 | Bulk fixes with preview, approval and undo log; opt-in shared-drive elevation | 4 wks |

Classifier first, network second, is deliberate: it front-loads the part that can be tested for free and defers every step that needs Google credentials.

**Revised estimate: 5.5 weeks to public, not 3–4.** The original figure did not include shared drives, two auth modes or any test strategy.

## 8. Security and privacy

- Read-only scopes, enforced: the tool refuses to run if its credential carries a write scope and `--allow-writes` was not passed.
- **File names are company data.** The SQLite store and both outputs stay on the machine that ran the scan. `--redact` replaces file names with hashes for a report that can be shared with a vendor or posted publicly.
- No telemetry, no network calls except to Google.
- Credentials read from a path or env var only. Never logged. The `.gitignore` from CLAUDE.md applies, plus `*.sqlite` and `reports/`.
- Debug logs must not contain permission emails by default.
- Published artefacts carry no real tenant data (CLAUDE.md rules 1, 2, 4). The sample report in the README is generated from the synthetic fixture set.

## 9. Honest limits for the README

1. Deleted users' files are unrecoverable unless the data was transferred.
2. Suspended users cannot be impersonated **[report]**, so their owned files have partial coverage.
3. File-level scanning inside shared drives requires access to that drive; membership and external members are always complete.
4. Consumer-domain detection is a heuristic.
5. A scan is a point in time; sharing changes the moment after.
6. The tool reads permissions, not content — it cannot tell you whether an exposed file is sensitive. Stage 4.
7. Any finding can be stale by the time it is read; always verify before acting.

## 10. Phase 1: what still must be checked

**Updated 15 December 2026, after the first real run.** `me` mode was run end
to end against a personal Google account: 69 files read, 47 reported exposed.
That answered item 3 and changed the shape of the list; it also found three
bugs, recorded in the README. Items 1, 2 and 4 still need a Workspace tenant.

**Answered**

3. ~~**Restricted-scope verification**~~ — answered. A Desktop OAuth client in
   a self-made Cloud project, consent screen left in *Testing* with the author
   as the only test user, reaches `drive.metadata.readonly` immediately. No
   verification, no CASA assessment, no waiting. Setup is minutes **[run]**.
   This is the single biggest adoption risk retired.

   Also learned, unprompted: `drives.list` is **not** covered by
   `drive.metadata.readonly`. `me` mode therefore cannot see shared drives at
   all, and widening the scope to reach them would cost every user more access
   than the tool needs. `me` mode now says so and counts it as missing
   coverage rather than reporting zero drives **[run]**.

**Still open** — all three need a Workspace tenant, which nobody has pointed at
this yet.

1. **Suspended-user impersonation.** Confirm it fails and with which error. Current evidence is third-party **[report]**. Drives the whole of B7.
2. **`includePermissionsForView=published`** — does it actually surface published-to-web state, and under `drive.metadata.readonly`? Decides B4 and whether `--deep` is needed.
4. **Quota model** — which model a new project gets, and whether per-impersonated-user allowances really are separate. Sets the concurrency default (B6).
5. **GAM's exact Drive reporting commands** — read the GAMADV-XTD3 wiki pages on `print filelist`, `permissionmatch` and `showshareddrivepermissions` properly, so the "what we do differently" claim is specific and GAM is credited accurately, not strawmanned.

Then: go, go narrower, or stop.

## 11. Still open for the author

- Project name. `exposed` is the working name; check npm and GitHub for collisions before committing to it.
- Second connector after Drive: Microsoft OneDrive/SharePoint (bigger market, much harder API) or Slack/Notion (easier, smaller finding set)?
- **Sequencing against idea 4 (SaaS backup).** Both build a Google connector and both are "selected". At 8 h/week, two in flight means neither ships. Which one gets the next six weeks?

## Sources

Read while writing this design:

- https://developers.google.com/workspace/drive/api/reference/rest/v3/files
- https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list
- https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/list
- https://developers.google.com/workspace/drive/api/reference/rest/v3/revisions/list
- https://developers.google.com/workspace/drive/api/guides/manage-sharing
- https://developers.google.com/workspace/drive/api/guides/manage-revisions
- https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- https://developers.google.com/workspace/drive/api/guides/quotas
- https://issuetracker.google.com/issues/555109596
- https://trufflesecurity.com/docs/google-drive-domain-wide-delegation-dwd
- https://knowledge.workspace.google.com/admin/getting-started/about-your-google-workspace-free-trial
- https://github.com/HeadspaceMeditation/gdrive-audit
- https://github.com/ripeart/Shared-Drive-Audit
- https://github.com/popstas/google-drive-access
- https://github.com/Primus-Izzy/Guardian_for_Drive
- https://github.com/writer/aperio
- https://github.com/taers232c/GAMADV-XTD3/wiki/Users-Drive-Files-Display
- https://github.com/taers232c/GAMADV-XTD3/wiki/Permission-Matches
