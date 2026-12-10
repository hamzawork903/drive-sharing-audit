# Prior art

Checked **9 December 2026**. This file records what was looked at, how deeply,
and what it does that this project does not — including the places where an
existing tool is simply better.

Evidence levels: **code read** · **docs read** (README, wiki, reference pages)
· **summary only** (search results and third-party write-ups).

## Open source

| Project | Licence | Evidence | What it does | Where it stops |
|---|---|---|---|---|
| [GAM / GAMADV-XTD3](https://github.com/taers232c/GAMADV-XTD3) | Apache-2.0 | docs read (wiki: Users Drive Files Display, Users Drive Permissions, Permission Matches) | A full Google Workspace admin toolkit. `print filelist` with `permissions`, `permissionmatch` and `pmfilter` can produce exactly the raw data this project collects, domain-wide | Expert tool. The output is CSV for a spreadsheet, there is no severity, no coverage statement, no fix workflow and no history. Its own wiki notes permission matching costs an API call per file on shared drives |
| [HeadspaceMeditation/gdrive-audit](https://github.com/HeadspaceMeditation/gdrive-audit) | **none** | docs read | Service account with domain-wide delegation, traverses every user's Drive, exports permissions to CSV | **Archived September 2023. No licence, so it cannot legally be reused.** Its README says shared drive support was never finished |
| [ripeart/Shared-Drive-Audit](https://github.com/ripeart/Shared-Drive-Audit) | **none** | docs read | Python scripts producing a Markdown access report for all shared drives in a domain | No licence. Five commits, last April 2025. Shared drives only. Its README claims read-only while listing the full `drive` scope |
| [popstas/google-drive-access](https://github.com/popstas/google-drive-access) | MIT | docs read | Actively maintained, tested CLI that audits one shared drive and exports YAML and CSV | One drive, not a domain. Built around one company's Planfix workflow, and it writes: it can grant "anyone with the link" |
| [Primus-Izzy/Guardian_for_Drive](https://github.com/Primus-Izzy/Guardian_for_Drive) | MIT | docs read | Sheets add-on that audits a folder or My Drive, rates risk and can remove sharing | Runs as the signed-in user, 100–2000 files, no domain scan, and its README says there is no undo |
| [writer/aperio](https://github.com/writer/aperio) | MIT | docs read | SaaS security posture platform with a Google Workspace connector, SIEM forwarding, detection rules | A different product. Its README describes Workspace *settings*, Gmail and OAuth grants, not an inventory of file permissions |
| CISA ScubaGoggles | — | summary only | Checks Workspace configuration against a security baseline | Settings, not individual files |
| Hawk Eye, `pleno-dlp` | — | summary only | Scan file *content* for secrets and personal data | Do not look at who can open a file |

`FabriceFx/gdrive-shares-audit` appeared in search results as a close match. The
repository **404s** — gone, renamed or private — so nothing about it is verified.

## Google's own

| What | Who gets it | Evidence | Gap |
|---|---|---|---|
| File exposure report (Security centre) | Top editions only: Enterprise Plus, Frontline Plus, Education Standard/Plus, Enterprise Essentials Plus | docs read | Not available on Business Starter, Standard or Plus, where most small companies sit |
| Security investigation tool | Top editions only | docs read | **It does do bulk Drive remediation.** Where it is available it is better than this project at fixing things. The gap is the editions underneath, not the capability |
| Audit log pages | Broadly available | docs read | A log of sharing *events*, not a current list of exposed files |

## Commercial

Metomic, DoControl, Nightfall, Polymer, Nira, Nudge Security, Sola Security,
Cloudflare and Palo Alto Cortex all sell some version of this (**summary only**:
marketing pages and blog posts, no product used). They are supported products
with staff behind them. The trade is a sales call, a subscription, and an index
of your file names held by someone else.

## So why build it

No maintained, licensed, read-only tool covers **both** My Drives and shared
drives across a whole domain and produces a report a non-admin can read.

That gap is narrow and worth stating plainly: GAM already gets a technical admin
the same raw data, and Google's own tooling is better for anyone on a top
edition. What is missing is the middle — a small company on Business Standard
with no security team and nobody who writes GAM scripts.

Every star count in the open-source table above is between 0 and 11. This is an
under-served need, not a contested one. That cuts both ways, and it is the main
risk the project carries.
