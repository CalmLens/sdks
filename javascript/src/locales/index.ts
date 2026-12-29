import type { CalmLensLocale } from "../ui/Locale";
import { registerLocale } from "../ui/Locale";
import { ar } from "./ar";
import { de } from "./de";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { he } from "./he";
import { it } from "./it";
import { ja } from "./ja";
import { ko } from "./ko";
import { nl } from "./nl";
import { pt } from "./pt";
import { zh } from "./zh";

export type { CalmLensLocale };
export { ar, de, en, es, fr, he, it, ja, ko, nl, pt, registerLocale, zh };

export const locales: Record<string, CalmLensLocale> = {
  en,
  es,
  fr,
  de,
  pt,
  it,
  nl,
  ja,
  ko,
  zh,
  ar,
  he,
};
