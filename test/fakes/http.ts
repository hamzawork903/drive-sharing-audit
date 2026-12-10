import type { Fetcher, TokenSource } from "../../src/google/http.js";

export const fakeTokens: TokenSource = {
  token: (subject?: string) => Promise.resolve(subject ? `token-for-${subject}` : "token"),
};

export interface Recorded {
  readonly url: URL;
  readonly subjectHeader: string | undefined;
}

export interface Reply {
  readonly status?: number;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

/**
 * A fetcher driven by a queue of replies, recording every request. Google is
 * never contacted: these tests prove the client's behaviour, not Google's.
 */
export class FakeFetch {
  readonly requests: Recorded[] = [];
  #replies: Reply[];

  constructor(replies: Reply[]) {
    this.#replies = replies;
  }

  get fetcher(): Fetcher {
    return (url, init) => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      this.requests.push({ url: new URL(url), subjectHeader: headers["authorization"] });
      const reply = this.#replies.shift() ?? { status: 500, body: { error: { message: "no reply queued" } } };
      const status = reply.status ?? 200;
      return Promise.resolve(
        new Response(JSON.stringify(reply.body ?? {}), {
          status,
          headers: { "content-type": "application/json", ...reply.headers },
        }),
      );
    };
  }

  /** Query parameters of the request at `index`. */
  params(index = 0): Record<string, string> {
    const request = this.requests[index];
    if (!request) throw new Error(`no request at index ${String(index)}`);
    return Object.fromEntries(request.url.searchParams.entries());
  }
}
