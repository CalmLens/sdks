import { describe, expect, it } from "bun:test";
import {
  ar,
  de,
  en,
  es,
  fr,
  he,
  it as itLocale,
  ja,
  ko,
  locales,
  nl,
  pt,
  zh,
} from "../src/locales";
import { DEFAULT_CHAT_MESSAGES } from "../src/ui/chat/Messages";
import { DEFAULT_COMMENTS_MESSAGES } from "../src/ui/comments/Messages";
import { DEFAULT_COMPOSER_MESSAGES } from "../src/ui/composer/Messages";
import {
  type CalmLensLocale,
  type CalmLensLocaleMessages,
  clearLocaleAttributes,
  getRegisteredLocale,
  isRtlLocale,
  localeCode,
  localeDirection,
  registerLocale,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "../src/ui/Locale";
import { DEFAULT_MESSAGES } from "../src/ui/Messages";
import { DEFAULT_PAGE_STRIP_MESSAGES } from "../src/ui/pages/Messages";
import { DEFAULT_PHOTO_EDITOR_MESSAGES } from "../src/ui/photos/Messages";
import { DEFAULT_REVIEW_QUEUE_MESSAGES } from "../src/ui/queue/Messages";
import { DEFAULT_REPORT_MESSAGES } from "../src/ui/report/Messages";
import { DEFAULT_REVIEWS_MESSAGES } from "../src/ui/reviews/Messages";
import { serverRoot } from "../src/ui/ServerTheme";
import { DEFAULT_VIEWER_MESSAGES } from "../src/ui/viewers/ViewerMessages";

const DOMAINS: Record<keyof CalmLensLocaleMessages, Record<string, string>> = {
  uploader: DEFAULT_MESSAGES as unknown as Record<string, string>,
  comments: DEFAULT_COMMENTS_MESSAGES as unknown as Record<string, string>,
  reviews: DEFAULT_REVIEWS_MESSAGES as unknown as Record<string, string>,
  composer: DEFAULT_COMPOSER_MESSAGES as unknown as Record<string, string>,
  chat: DEFAULT_CHAT_MESSAGES as unknown as Record<string, string>,
  report: DEFAULT_REPORT_MESSAGES as unknown as Record<string, string>,
  photos: DEFAULT_PHOTO_EDITOR_MESSAGES as unknown as Record<string, string>,
  queue: DEFAULT_REVIEW_QUEUE_MESSAGES as unknown as Record<string, string>,
  pages: DEFAULT_PAGE_STRIP_MESSAGES as unknown as Record<string, string>,
  viewer: DEFAULT_VIEWER_MESSAGES as unknown as Record<string, string>,
};

const ALL_PACKS: Array<[string, CalmLensLocale, "ltr" | "rtl"]> = [
  ["en", en, "ltr"],
  ["es", es, "ltr"],
  ["fr", fr, "ltr"],
  ["de", de, "ltr"],
  ["pt", pt, "ltr"],
  ["it", itLocale, "ltr"],
  ["nl", nl, "ltr"],
  ["ja", ja, "ltr"],
  ["ko", ko, "ltr"],
  ["zh", zh, "ltr"],
  ["ar", ar, "rtl"],
  ["he", he, "rtl"],
];

const placeholdersOf = (template: string): string[] =>
  [...template.matchAll(/\{[a-zA-Z0-9_]+\}/g)].map((m) => m[0]).sort();

const makeFakeElement = (attrs: Record<string, string> = {}) => {
  const _attrs = new Map(Object.entries(attrs));
  return {
    getAttribute: (name: string) => _attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      _attrs.set(name, value);
    },
    hasAttribute: (name: string) => _attrs.has(name),
    removeAttribute: (name: string) => {
      _attrs.delete(name);
    },
    _attrs,
  } as unknown as HTMLElement & { _attrs: Map<string, string> };
};

describe("built-in locale packs", () => {
  it("exports all 12 packs from src/locales with expected direction", () => {
    expect(Object.keys(locales).sort()).toEqual(ALL_PACKS.map(([code]) => code).sort());
    for (const [code, pack, dir] of ALL_PACKS) {
      expect(pack.code).toBe(code);
      expect(pack.dir).toBe(dir);
      expect(locales[code]).toBe(pack);
    }
  });

  it("defines every key across all 10 domains with preserved placeholders", () => {
    const missing: string[] = [];
    const empty: string[] = [];
    const placeholderMismatches: string[] = [];

    for (const [code, pack] of ALL_PACKS) {
      for (const [domain, defaults] of Object.entries(DOMAINS) as Array<
        [keyof CalmLensLocaleMessages, Record<string, string>]
      >) {
        const table = pack[domain] as Record<string, unknown> | undefined;
        if (!table) {
          missing.push(`${code}.${domain} (entire domain)`);
          continue;
        }
        const defaultKeys = Object.keys(defaults).sort();
        const packKeys = Object.keys(table).sort();
        const extra = packKeys.filter((k) => !Object.hasOwn(defaults, k));
        if (extra.length > 0) {
          missing.push(`${code}.${domain} unexpected keys: ${extra.join(", ")}`);
        }
        for (const key of defaultKeys) {
          const val = table[key];
          if (typeof val !== "string") {
            missing.push(`${code}.${domain}.${key}`);
            continue;
          }
          if (val.trim() === "" && !(domain === "uploader" && key === "selected")) {
            empty.push(`${code}.${domain}.${key}`);
          }
          const expectedTokens = placeholdersOf(defaults[key] ?? "");
          const actualTokens = placeholdersOf(val);
          if (expectedTokens.join(",") !== actualTokens.join(",")) {
            placeholderMismatches.push(
              `${code}.${domain}.${key}: expected [${expectedTokens.join(", ")}] got [${actualTokens.join(", ")}]`,
            );
          }
        }
      }
    }

    expect(missing).toEqual([]);
    expect(empty).toEqual([]);
    expect(placeholderMismatches).toEqual([]);
  });
});

describe("Locale helpers and RTL handling", () => {
  it("detects RTL BCP 47 tags and scripts accurately", () => {
    for (const tag of ["ar", "ar-SA", "ar-EG", "he", "he-IL", "fa", "ur", "ku-Arab", "en-Hebr"]) {
      expect(isRtlLocale(tag)).toBe(true);
    }
    for (const tag of ["en", "en-US", "es-MX", "fr-FR", "ja", "ko", "zh-CN", undefined, ""]) {
      expect(isRtlLocale(tag)).toBe(false);
    }
  });

  it("registers locales and resolves exact and base subtag fallbacks", () => {
    registerLocale(es);
    registerLocale(ar);

    expect(getRegisteredLocale("es")).toBe(es);
    expect(getRegisteredLocale("es-MX")).toBe(es);
    expect(getRegisteredLocale("ar_EG")).toBe(ar);
    expect(localeCode(es)).toBe("es");
    expect(localeCode("  fr-CA  ")).toBe("fr-CA");
    expect(localeCode(undefined)).toBeUndefined();
    expect(localeDirection(ar)).toBe("rtl");
    expect(localeDirection("ar-SA")).toBe("rtl");
    expect(localeDirection("es-MX")).toBe("ltr");
    expect(localeDirection("fa")).toBe("rtl");
    expect(localeDirection(undefined)).toBeUndefined();
  });

  it("merges locale pack messages beneath explicit per-widget overrides", () => {
    registerLocale(fr);
    const merged = resolveLocaleMessages("comments", "fr-CA", {
      post: "Publier maintenant",
    });
    expect(merged?.post).toBe("Publier maintenant");
    expect(merged?.cancel).toBe(fr.comments?.cancel);

    const fromPack = resolveLocaleMessages("reviews", ar);
    expect(fromPack?.submit).toBe(ar.reviews?.submit);

    const overrideOnly = resolveLocaleMessages("comments", undefined, { post: "Go" });
    expect(overrideOnly).toEqual({ post: "Go" });
  });

  it("syncs lang/dir attributes while preserving pre-existing host attributes", () => {
    const owned = makeFakeElement();
    syncLocaleAttributes(owned, ar);
    expect(owned.getAttribute("lang")).toBe("ar");
    expect(owned.getAttribute("dir")).toBe("rtl");

    // Switching updates CalmLens-managed attributes.
    syncLocaleAttributes(owned, es);
    expect(owned.getAttribute("lang")).toBe("es");
    expect(owned.getAttribute("dir")).toBe("ltr");

    // Clearing removes CalmLens-managed attributes.
    syncLocaleAttributes(owned, undefined);
    expect(owned.hasAttribute("lang")).toBe(false);
    expect(owned.hasAttribute("dir")).toBe(false);

    // Pre-existing host attributes are left untouched.
    const host = makeFakeElement({ lang: "de-AT", dir: "ltr" });
    syncLocaleAttributes(host, ar);
    expect(host.getAttribute("lang")).toBe("de-AT");
    expect(host.getAttribute("dir")).toBe("ltr");
    clearLocaleAttributes(host);
    expect(host.getAttribute("lang")).toBe("de-AT");
    expect(host.getAttribute("dir")).toBe("ltr");
  });

  it("emits lang and dir in serverRoot when locale is set", () => {
    const rtl = serverRoot("comments", { locale: ar });
    expect(rtl.lang).toBe("ar");
    expect(rtl.dir).toBe("rtl");

    const ltr = serverRoot("reviews", { locale: "es-MX" });
    expect(ltr.lang).toBe("es-MX");
    expect(ltr.dir).toBe("ltr");

    const none = serverRoot("uploader", {});
    expect(none.lang).toBeUndefined();
    expect(none.dir).toBeUndefined();
  });
});
