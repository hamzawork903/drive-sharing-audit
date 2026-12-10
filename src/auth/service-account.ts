/**
 * Domain mode: a service account with domain-wide delegation.
 *
 * One signed JWT per impersonated user, cached, because a tenant scan
 * impersonates every account in turn and re-signing per request would cost
 * more than the API calls.
 */

import { readFile } from "node:fs/promises";

import { JWT } from "google-auth-library";

import type { TokenSource } from "../google/http.js";
import { assertReadOnly, READ_SCOPES } from "./scopes.js";

export interface ServiceAccountKey {
  readonly client_email: string;
  readonly private_key: string;
}

export interface ServiceAccountOptions {
  readonly key: ServiceAccountKey;
  /** The subject used when a call does not name one. */
  readonly defaultSubject: string;
  readonly scopes?: readonly string[];
}

/** Read a service account key from disk, failing clearly if it is not one. */
export async function readServiceAccountKey(path: string): Promise<ServiceAccountKey> {
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  const key = parsed as Partial<ServiceAccountKey>;
  if (typeof key.client_email !== "string" || typeof key.private_key !== "string") {
    throw new Error(`${path} is not a Google service account key (no client_email/private_key)`);
  }
  return { client_email: key.client_email, private_key: key.private_key };
}

export class ServiceAccountTokens implements TokenSource {
  readonly #key: ServiceAccountKey;
  readonly #scopes: readonly string[];
  readonly #defaultSubject: string;
  readonly #clients = new Map<string, JWT>();

  constructor(options: ServiceAccountOptions) {
    const scopes = options.scopes ?? READ_SCOPES;
    assertReadOnly(scopes);
    this.#key = options.key;
    this.#scopes = scopes;
    this.#defaultSubject = options.defaultSubject;
  }

  async token(subject?: string): Promise<string> {
    const who = subject ?? this.#defaultSubject;
    let client = this.#clients.get(who);
    if (!client) {
      client = new JWT({
        email: this.#key.client_email,
        key: this.#key.private_key,
        scopes: [...this.#scopes],
        subject: who,
      });
      this.#clients.set(who, client);
    }
    const { token } = await client.getAccessToken();
    if (!token) throw new Error(`no access token returned for ${who}`);
    return token;
  }
}
