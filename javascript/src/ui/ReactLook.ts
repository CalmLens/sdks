import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { syncClassNames, type WidgetClassNames } from "./ClassNames";
import { type LocaleInput, localeCode, localeDirection } from "./Locale";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Puts `classNames` on a component React draws. They go on again after each of its renders. */
export const usePartClasses = (
  root: RefObject<HTMLElement | null>,
  classNames: WidgetClassNames | undefined,
): void => {
  const had = useRef(false);
  useBeforePaint(() => {
    if (classNames || had.current) syncClassNames(root.current, classNames);
    had.current = Boolean(classNames);
  });
};

/** What `classNames` and `locale` put on a component's own element. */
export const lookAttributes = (
  className: string | undefined,
  classNames: WidgetClassNames | undefined,
  locale: LocaleInput | undefined,
): { className?: string; lang?: string; dir?: string } => ({
  className: [className, classNames?.root].filter(Boolean).join(" ") || undefined,
  ...(locale ? { lang: localeCode(locale), dir: localeDirection(locale) } : {}),
});
