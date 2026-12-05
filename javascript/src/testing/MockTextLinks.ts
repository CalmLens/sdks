// The links in a text asset, read as the API's link detection reads them (its
// textLinkDetection(collectLinks([], text))): web links, `www.` hosts and bare hosts on a real or
// test top-level domain, never email addresses, with `https://` added where the scheme was left
// out, links OCR or a line break split joined first, and each link listed once. testdata/
// text-links.json checks this reading against the API's own.

import { MOCK_TOP_LEVEL_DOMAINS } from "./MockTopLevelDomains";

const EMAIL = String.raw`[\w.%+-]+@[\w-]+(?:\.[\w-]+)+`;
const LINK = String.raw`\b(?:https?:\/\/|www\.)[^\s<>"'\x60]+|\b((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(xn--[a-z0-9-]{1,59}|[a-z]{2,63}))\b(\/[^\s<>"'\x60]*)?`;
// An email first, so neither its local part nor its domain is read as a bare host. Without an `@`
// no email can match, and skipping that alternative keeps a long run of letters from taking time
// quadratic in its length.
const LINK_OR_EMAIL = new RegExp(`(${EMAIL})|${LINK}`, "gi");
const LINK_ONLY = new RegExp(`()${LINK}`, "gi");
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;
// Reserved for documentation and testing (RFC 2606, RFC 6761).
const RESERVED_TEST_DOMAINS = new Set(["example", "test"]);
// Top-level domains that are also file extensions: a link only with a path or a subdomain.
const FILE_EXTENSION_DOMAINS = new Set(["md", "mov", "py", "rs", "sh", "zip"]);
// A link a line ends partway through, and the next line, unless that starts a link of its own.
const WRAPPED_LINK_LINE =
  /\b((?:https?:\/\/|www\.)[^\s<>"'`]*)[ \t]*\n[ \t]*(?!(?:https?:|www\.))([a-z0-9][^\s<>"'`]*)/gi;
const UNFINISHED_LINK_END = /[-/_?=&#%~+]$/;
// The most links a text asset lists.
const MAX_TEXT_ASSET_LINKS = 1_000;

const isKnownDomain = (domain: string) =>
  MOCK_TOP_LEVEL_DOMAINS.has(domain) || RESERVED_TEST_DOMAINS.has(domain);

/** Whether a bare host (no scheme or `www.`) is a link. */
const isBareHostLink = (host: string, tld: string, path: string | undefined) => {
  const domain = tld.toLowerCase();
  // `Hello.World` is a sentence missing its space, not a host.
  if (tld !== domain && tld !== tld.toUpperCase()) return false;
  if (!isKnownDomain(domain)) return false;
  return !FILE_EXTENSION_DOMAINS.has(domain) || Boolean(path) || host.split(".").length > 2;
};

/** Whether `link` stops partway: it ends on a joining character or its host lacks a domain. */
const isUnfinishedLink = (link: string) => {
  if (UNFINISHED_LINK_END.test(link)) return true;
  const rest = link.replace(/^https?:\/\//i, "").replace(TRAILING_PUNCTUATION, "");
  if (/[/?#]/.test(rest)) return false;
  const labels = rest.replace(/^www\./i, "").split(".");
  return labels.length < 2 || !isKnownDomain(labels.at(-1)?.toLowerCase() ?? "");
};

/** `text` with the links OCR split around punctuation or a line ends partway through joined. */
const repairSplitLinks = (text: string) => {
  let repaired = text
    .replace(/\b(https?):\s*\/\/\s*/gi, "$1://")
    .replace(/\b((?:https?:\/\/|www\.)[a-z0-9-]+)\.\s+([a-z0-9-]+)/gi, "$1.$2")
    .replace(/\b((?:https?:\/\/|www\.)[^\s<>"'`]*[a-z0-9-])\s+\.([a-z0-9-]+)/gi, "$1.$2");
  for (let previous = ""; previous !== repaired; ) {
    previous = repaired;
    repaired = repaired.replace(WRAPPED_LINK_LINE, (match, link: string, rest: string) =>
      isUnfinishedLink(link) ? link + rest : match,
    );
  }
  return repaired;
};

/** The links the API's link detection lists for a text asset with this text. */
export const textLinks = (text: string): string[] => {
  const seen = new Set<string>();
  const links: string[] = [];
  const repaired = repairSplitLinks(text);
  for (const match of repaired.matchAll(repaired.includes("@") ? LINK_OR_EMAIL : LINK_ONLY)) {
    const [whole, email, host, tld, path] = match;
    if (email) continue;
    if (host && tld && !isBareHostLink(host, tld, path)) continue;
    const link = whole.replace(TRAILING_PUNCTUATION, "");
    const url = /^https?:\/\//i.test(link) ? link : `https://${link}`;
    if (seen.has(url.toLowerCase())) continue;
    seen.add(url.toLowerCase());
    links.push(url);
  }
  return links.slice(0, MAX_TEXT_ASSET_LINKS);
};
