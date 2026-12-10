/**
 * Consumer email domains.
 *
 * This is a heuristic, not a fact. It will miss providers that are not listed
 * and it will mislabel a small business that happens to use one of these
 * domains as its own. The README says so, and so does the report.
 *
 * Compiled by hand on 9 December 2026 from the most common free webmail
 * providers. No third-party list is vendored, so there is no licence to carry.
 */
export const CONSUMER_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "aol.com",
  "bellsouth.net",
  "btinternet.com",
  "comcast.net",
  "cox.net",
  "earthlink.net",
  "fastmail.com",
  "free.fr",
  "gmail.com",
  "gmx.com",
  "gmx.de",
  "gmx.net",
  "googlemail.com",
  "hey.com",
  "hotmail.co.uk",
  "hotmail.com",
  "hotmail.fr",
  "icloud.com",
  "inbox.com",
  "libero.it",
  "live.co.uk",
  "live.com",
  "mail.com",
  "mail.ru",
  "me.com",
  "msn.com",
  "naver.com",
  "orange.fr",
  "outlook.com",
  "pm.me",
  "proton.me",
  "protonmail.com",
  "qq.com",
  "rediffmail.com",
  "rocketmail.com",
  "sbcglobal.net",
  "sky.com",
  "t-online.de",
  "talktalk.net",
  "tutanota.com",
  "verizon.net",
  "virginmedia.com",
  "web.de",
  "yahoo.co.jp",
  "yahoo.co.uk",
  "yahoo.com",
  "yahoo.fr",
  "yandex.com",
  "yandex.ru",
  "ymail.com",
  "zoho.com",
]);

/** The domain part of an email address, lowercased. Null if there is not one. */
export function emailDomain(address: string | undefined): string | null {
  if (!address) return null;
  const at = address.lastIndexOf("@");
  if (at < 0 || at === address.length - 1) return null;
  return address.slice(at + 1).toLowerCase();
}

export function normaliseAddress(address: string): string {
  return address.trim().toLowerCase();
}

export function isConsumerDomain(domain: string): boolean {
  return CONSUMER_EMAIL_DOMAINS.has(domain.toLowerCase());
}
