/**
 * `me` mode: ordinary Google sign-in for one person's own Drive.
 *
 * This exists so the tool can be tried in two minutes by anyone, without a
 * Cloud project, a service account, or a super-admin. It is also how the
 * project is developed and demonstrated without a Workspace tenant.
 *
 * The flow is the loopback redirect: a short-lived HTTP server on 127.0.0.1
 * receives the code. The `state` parameter is checked, because any process on
 * the machine can reach that port while it is open.
 */

import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { AddressInfo } from "node:net";

import { OAuth2Client } from "google-auth-library";

import type { TokenSource } from "../google/http.js";
import { assertReadOnly, ME_SCOPES } from "./scopes.js";

export interface OAuthOptions {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Where the refresh token is kept. This file is a credential. */
  readonly tokenPath: string;
  readonly scopes?: readonly string[];
  /** Print the sign-in URL instead of trying to open a browser. */
  readonly noBrowser?: boolean;
  readonly log?: (message: string) => void;
}

interface StoredToken {
  readonly refresh_token?: string;
}

const PAGE = (message: string): string =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>drive-sharing-audit</title></head>
<body style="font:16px system-ui;padding:40px"><p>${message}</p></body></html>`;

/**
 * How to ask the operating system to open a URL.
 *
 * Separated from the spawn so it can be tested: on Windows this goes through
 * cmd.exe, where `&` ends a command, and an OAuth URL is nothing but `&`.
 * Unquoted, the browser receives everything up to the first one and Google
 * answers "Required parameter is missing: response_type". The quotes, and
 * the verbatim flag that stops Node re-escaping them, are the whole fix.
 */
export function browserCommand(
  platform: NodeJS.Platform,
  url: string,
): { readonly command: string; readonly args: readonly string[]; readonly verbatim: boolean } {
  if (platform === "win32") {
    return { command: "cmd", args: ["/c", "start", '""', `"${url}"`], verbatim: true };
  }
  return { command: platform === "darwin" ? "open" : "xdg-open", args: [url], verbatim: false };
}

function openBrowser(url: string): void {
  // A quote in the URL would break the quoting above. Google never sends one,
  // and a printed URL is a fine fallback, so refuse rather than guess.
  if (url.includes('"')) return;
  const { command, args, verbatim } = browserCommand(process.platform, url);
  try {
    spawn(command, [...args], {
      stdio: "ignore",
      detached: true,
      windowsVerbatimArguments: verbatim,
    }).unref();
  } catch {
    // The URL is always printed as well, so a failure here is not fatal.
  }
}

export class UserTokens implements TokenSource {
  #client: OAuth2Client;
  readonly #options: OAuthOptions;
  readonly #scopes: readonly string[];
  #authorised = false;

  constructor(options: OAuthOptions) {
    const scopes = options.scopes ?? ME_SCOPES;
    assertReadOnly(scopes);
    this.#options = options;
    this.#scopes = scopes;
    this.#client = new OAuth2Client({
      clientId: options.clientId,
      clientSecret: options.clientSecret,
    });
  }

  /** Reuse a stored refresh token, or sign in and store a new one. */
  async authorise(): Promise<void> {
    if (this.#authorised) return;
    const stored = await this.#readStored();
    if (stored?.refresh_token) {
      this.#client.setCredentials({ refresh_token: stored.refresh_token });
      this.#authorised = true;
      return;
    }
    await this.#signIn();
    this.#authorised = true;
  }

  async token(): Promise<string> {
    await this.authorise();
    const { token } = await this.#client.getAccessToken();
    if (!token) throw new Error("Google did not return an access token");
    return token;
  }

  /** The address of the signed-in account, which `me` mode scans. */
  /**
   * The address of the signed-in account.
   *
   * Asked of Drive, not of OpenID Connect. The obvious endpoint is
   * openidconnect.googleapis.com/v1/userinfo, but that needs an identity
   * scope, and adding one to get a single string would widen what this tool
   * asks permission for. Drive's own about.get answers it inside the one
   * read-only metadata scope we already hold. Found by running it: the
   * userinfo call failed with invalid_request.
   */
  async whoami(): Promise<string> {
    await this.authorise();
    const response = await this.#client.request<{ user?: { emailAddress?: string } }>({
      url: "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)",
    });
    const email = response.data.user?.emailAddress;
    if (!email) throw new Error("could not read the signed-in account's address");
    return email.toLowerCase();
  }

  async #readStored(): Promise<StoredToken | null> {
    try {
      return JSON.parse(await readFile(this.#options.tokenPath, "utf8")) as StoredToken;
    } catch {
      return null;
    }
  }

  async #store(refreshToken: string): Promise<void> {
    await mkdir(dirname(this.#options.tokenPath), { recursive: true, mode: 0o700 });
    await writeFile(
      this.#options.tokenPath,
      `${JSON.stringify({ refresh_token: refreshToken }, null, 2)}\n`,
      { mode: 0o600 },
    );
  }

  async #signIn(): Promise<void> {
    const log = this.#options.log ?? ((message: string) => process.stderr.write(`${message}\n`));
    const state = randomBytes(16).toString("hex");

    const code = await new Promise<string>((resolve, reject) => {
      const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        if (url.pathname !== "/callback") {
          response.writeHead(404).end();
          return;
        }
        const returned = url.searchParams.get("state");
        const received = url.searchParams.get("code");
        const error = url.searchParams.get("error");

        if (error) {
          response.writeHead(200, { "content-type": "text/html" }).end(PAGE("Sign-in refused."));
          server.close();
          reject(new Error(`sign-in refused: ${error}`));
          return;
        }
        if (returned !== state) {
          // Any local process can hit this port; an unexpected state means
          // the response did not come from the sign-in we started.
          response.writeHead(400, { "content-type": "text/html" }).end(PAGE("Unexpected request."));
          server.close();
          reject(new Error("sign-in state did not match; aborted"));
          return;
        }
        if (!received) {
          response.writeHead(400, { "content-type": "text/html" }).end(PAGE("No code returned."));
          server.close();
          reject(new Error("no authorisation code returned"));
          return;
        }

        response
          .writeHead(200, { "content-type": "text/html" })
          .end(PAGE("Signed in. You can close this tab and return to the terminal."));
        server.close();
        resolve(received);
      });

      server.on("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address() as AddressInfo;
        const redirectUri = `http://127.0.0.1:${String(port)}/callback`;
        // The redirect URI is only known once the ephemeral port is bound,
        // so the client is rebuilt here rather than at construction.
        this.#client = new OAuth2Client({
          clientId: this.#options.clientId,
          clientSecret: this.#options.clientSecret,
          redirectUri,
        });
        const url = this.#client.generateAuthUrl({
          access_type: "offline",
          prompt: "consent",
          scope: [...this.#scopes],
          state,
          redirect_uri: redirectUri,
        });
        log(`Open this page to sign in:\n${url}\n`);
        if (!this.#options.noBrowser) openBrowser(url);
      });
    });

    const { tokens } = await this.#client.getToken(code);
    this.#client.setCredentials(tokens);
    if (tokens.refresh_token) {
      await this.#store(tokens.refresh_token);
      log(`Saved a refresh token to ${this.#options.tokenPath}. Treat that file as a password.`);
    }
  }
}
