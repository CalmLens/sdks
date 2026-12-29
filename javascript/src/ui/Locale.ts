// Zero-bloat locale core: types, RTL detection, runtime registry, and safe `lang`/`dir` attribute
// syncing. Never imports any translation pack so English-only bundles stay unchanged.

import type { ChatMessages } from "./chat/Messages";
import type { CommentsMessages } from "./comments/Messages";
import type { ComposerMessages } from "./composer/Messages";
import type { CalmLensMessages } from "./Messages";
import type { PageStripMessages } from "./pages/Messages";
import type { PhotoEditorMessages } from "./photos/Messages";
import type { ReviewQueueMessages } from "./queue/Messages";
import type { ReportMessages } from "./report/Messages";
import type { ReviewsMessages } from "./reviews/Messages";
import type { ViewerMessages } from "./viewers/ViewerMessages";

export type LocaleDirection = "ltr" | "rtl";

export interface CalmLensLocaleMessages {
  uploader?: Partial<CalmLensMessages>;
  comments?: Partial<CommentsMessages>;
  reviews?: Partial<ReviewsMessages>;
  composer?: Partial<ComposerMessages>;
  chat?: Partial<ChatMessages>;
  report?: Partial<ReportMessages>;
  photos?: Partial<PhotoEditorMessages>;
  queue?: Partial<ReviewQueueMessages>;
  pages?: Partial<PageStripMessages>;
  viewer?: Partial<ViewerMessages>;
}

/** A complete or partial translation pack for all CalmLens widgets. */
export interface CalmLensLocale extends CalmLensLocaleMessages {
  /** BCP 47 tag, for example `"es"`, `"fr"`, `"ar"`, or `"pt-BR"`. */
  readonly code: string;
  /** Writing direction for widgets using this locale. */
  readonly dir: LocaleDirection;
}

/** Either a BCP 47 tag (resolved from registered locales / browser `Intl`) or a locale object. */
export type LocaleInput = string | CalmLensLocale;

const RTL_LANGS = new Set([
  "ar",
  "arc",
  "dv",
  "fa",
  "ha",
  "he",
  "iw",
  "khw",
  "ks",
  "ku",
  "ps",
  "ur",
  "yi",
]);

const normalizeTag = (code: string): string => code.trim().replaceAll("_", "-").toLowerCase();

/** Returns `true` for right-to-left BCP 47 language tags or `-Arab` / `-Hebr` scripts. */
export const isRtlLocale = (code: string | undefined): boolean => {
  if (!code) return false;
  const parts = normalizeTag(code).split("-").filter(Boolean);
  const lang = parts[0];
  if (!lang) return false;
  if (RTL_LANGS.has(lang)) return true;
  return parts.includes("arab") || parts.includes("hebr");
};

/** Extracts the BCP 47 tag from a `LocaleInput`. */
export const localeCode = (locale: LocaleInput | undefined): string | undefined => {
  if (!locale) return undefined;
  if (typeof locale === "object") return locale.code;
  const trimmed = locale.trim();
  return trimmed || undefined;
};

/** Resolves the text direction (`"ltr"` or `"rtl"`) for a `LocaleInput`. */
export const localeDirection = (locale: LocaleInput | undefined): LocaleDirection | undefined => {
  if (!locale) return undefined;
  if (typeof locale === "object") return locale.dir;
  const code = localeCode(locale);
  if (!code) return undefined;
  const registered = getRegisteredLocale(code);
  if (registered) return registered.dir;
  return isRtlLocale(code) ? "rtl" : "ltr";
};

const registry = new Map<string, CalmLensLocale>();

/** Registers a locale pack globally so string tags like `locale="es"` or `locale="es-MX"` resolve it. */
export const registerLocale = (pack: CalmLensLocale): CalmLensLocale => {
  const normalized = normalizeTag(pack.code);
  registry.set(normalized, pack);
  const base = normalized.split("-")[0];
  if (base && !registry.has(base)) registry.set(base, pack);
  return pack;
};

/** Finds a registered locale pack by exact tag, language+script, or base language subtag. */
export const getRegisteredLocale = (code: string | undefined): CalmLensLocale | undefined => {
  if (!code) return undefined;
  const normalized = normalizeTag(code);
  const exact = registry.get(normalized);
  if (exact) return exact;
  const parts = normalized.split("-").filter(Boolean);
  if (parts.length >= 2) {
    const langScript = registry.get(`${parts[0]}-${parts[1]}`);
    if (langScript) return langScript;
  }
  return parts[0] ? registry.get(parts[0]) : undefined;
};

/** Merges a locale pack's messages for `domain` beneath any explicit per-widget `overrides`. */
export const resolveLocaleMessages = <D extends keyof CalmLensLocaleMessages>(
  domain: D,
  locale: LocaleInput | undefined,
  overrides?: CalmLensLocaleMessages[D],
): CalmLensLocaleMessages[D] | undefined => {
  const pack =
    typeof locale === "object" ? locale : locale ? getRegisteredLocale(locale) : undefined;
  const base = pack?.[domain];
  if (!base) return overrides;
  if (!overrides) return base;
  return { ...base, ...overrides };
};

interface OwnedLocaleAttrs {
  lang?: boolean;
  dir?: boolean;
}

const ownedAttrs = new WeakMap<HTMLElement, OwnedLocaleAttrs>();

/**
 * Applies `lang` and `dir` attributes to `root` when `locale` is set, tracking only attributes
 * that CalmLens added so pre-existing host `lang` / `dir` attributes are preserved untouched.
 */
export const syncLocaleAttributes = (
  root: HTMLElement | null | undefined,
  locale: LocaleInput | undefined,
): void => {
  if (!root || typeof root.setAttribute !== "function") return;
  const code = localeCode(locale);
  const dir = localeDirection(locale);
  const owned = ownedAttrs.get(root) ?? {};

  if (!code) {
    clearLocaleAttributes(root);
    return;
  }

  if (owned.lang || !root.hasAttribute("lang")) {
    if (root.getAttribute("lang") !== code) root.setAttribute("lang", code);
    owned.lang = true;
  }
  if (dir && (owned.dir || !root.hasAttribute("dir"))) {
    if (root.getAttribute("dir") !== dir) root.setAttribute("dir", dir);
    owned.dir = true;
  }
  if (owned.lang || owned.dir) ownedAttrs.set(root, owned);
};

/** Removes only `lang` / `dir` attributes that CalmLens added to `root`. */
export const clearLocaleAttributes = (root: HTMLElement | null | undefined): void => {
  if (!root || typeof root.removeAttribute !== "function") return;
  const owned = ownedAttrs.get(root);
  if (!owned) return;
  if (owned.lang) root.removeAttribute("lang");
  if (owned.dir) root.removeAttribute("dir");
  ownedAttrs.delete(root);
};
