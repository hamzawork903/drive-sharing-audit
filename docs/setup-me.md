# Scanning your own Drive

This takes about five minutes and needs no admin rights. It scans only files
you own.

> Walked through end to end against Google on 15 December 2026, on a personal
> account, in the Google Cloud console's current "Google Auth Platform" layout.
> If your console looks different or a step does not match, please open an
> issue — getting setup right is the difference between a tool people use and
> one they abandon.

## 1. Make a Google Cloud project

1. Go to <https://console.cloud.google.com/projectcreate> and create a project.
   Any name. It costs nothing.
2. Enable the Drive API: **APIs & Services → Library → Google Drive API →
   Enable**.

## 2. Configure the consent screen

**APIs & Services → OAuth consent screen**, shown in newer projects as
**Google Auth Platform**, split across *Branding*, *Audience* and *Data access*.

- User type: **Internal** if your account is part of a Google Workspace
  organisation, **External** otherwise.
- Fill in the app name and your own email. Nothing else is required.
- Add the scope `https://www.googleapis.com/auth/drive.metadata.readonly`.
- If you chose **External**, add your own address under **Test users**.
  Leave the app in *Testing*. You do not need to publish it, and because
  you are the only user, you do not need Google's verification.

## 3. Create a Desktop app client

**APIs & Services → Credentials → Create credentials → OAuth client ID →
Desktop app.**

Copy the client ID and client secret.

## 4. Run it

```sh
export DRIVE_AUDIT_OAUTH_CLIENT_ID='...'
export DRIVE_AUDIT_OAUTH_CLIENT_SECRET='...'
node dist/cli/main.js me
```

Or `doctor` first, which signs in and checks what is reachable without
scanning anything:

```sh
node dist/cli/main.js doctor
```

A browser opens for sign-in. If it does not, the URL is printed — add
`--no-browser` to skip the attempt entirely.

The report lands in `./reports`.

## About the token file

After the first sign-in, a refresh token is saved to
`~/.config/drive-sharing-audit/token.json` with permissions `0600`.

**That file is a credential.** Anyone who copies it can read the metadata of
every file you own until it is revoked. To revoke it, delete the file and
remove the app at <https://myaccount.google.com/permissions>.

Pass `--token <path>` to keep it somewhere else.
