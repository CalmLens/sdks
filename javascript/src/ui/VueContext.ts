import {
  type App,
  type ComputedRef,
  computed,
  type InjectionKey,
  inject,
  type MaybeRefOrGetter,
  provide,
  toValue,
} from "vue";
import type { ViewerClaims } from "../client/CalmLensTypes";
import { mergeClassNames, type WidgetClassNames } from "./ClassNames";
import type { WidgetIcons } from "./Icons";
import type { LocaleInput } from "./Locale";
import type { CalmLensMessages } from "./Messages";
import type { SiteTheme } from "./SiteTheme";
import {
  type CalmLensProvidedOptions,
  type UploadFile,
  withProvidedOptions,
} from "./UploadController";

export interface CalmLensVueProvidedOptions<F extends UploadFile = File>
  extends CalmLensProvidedOptions<F> {
  viewerClaims?: ViewerClaims;
  theme?: SiteTheme | null;
  messages?: Partial<CalmLensMessages>;
  icons?: WidgetIcons;
  classNames?: WidgetClassNames;
  locale?: LocaleInput;
}

const mergeVueProvided = <F extends UploadFile>(
  outer: CalmLensVueProvidedOptions<F> | undefined,
  inner: CalmLensVueProvidedOptions<F>,
): CalmLensVueProvidedOptions<F> => ({
  ...withProvidedOptions(outer, inner),
  viewerClaims:
    outer?.viewerClaims || inner.viewerClaims
      ? { ...outer?.viewerClaims, ...inner.viewerClaims }
      : undefined,
  theme: inner.theme !== undefined ? inner.theme : outer?.theme,
  messages:
    outer?.messages || inner.messages ? { ...outer?.messages, ...inner.messages } : undefined,
  icons: outer?.icons || inner.icons ? { ...outer?.icons, ...inner.icons } : undefined,
  classNames: mergeClassNames(outer?.classNames, inner.classNames),
  locale: inner.locale !== undefined ? inner.locale : outer?.locale,
});

export const CALMLENS_PROVIDED_KEY: InjectionKey<ComputedRef<CalmLensVueProvidedOptions<any>>> =
  Symbol("calmlens");

/**
 * Gives every CalmLens widget and `useCalmLensUpload` in this component's descendants reactive
 * defaults (`uploaderId`, `tokenUrl`, `baseUrl`, `cdnBaseUrl`, `viewerClaims`, `theme`, `messages`,
 * `icons`, `classNames`, `locale`), so they needn't be passed to each one. Pass a plain object, ref, or getter.
 */
export const provideCalmLens = <F extends UploadFile = File>(
  options: MaybeRefOrGetter<CalmLensVueProvidedOptions<F>>,
  app?: App,
): void => {
  if (app) {
    app.provide(
      CALMLENS_PROVIDED_KEY,
      computed(() => toValue(options)),
    );
    return;
  }
  const outer = inject(CALMLENS_PROVIDED_KEY, undefined);
  provide(
    CALMLENS_PROVIDED_KEY,
    computed(() => mergeVueProvided(outer?.value, toValue(options))),
  );
};

export const useCalmLensProvided = (): ComputedRef<CalmLensVueProvidedOptions<any>> | undefined =>
  inject(CALMLENS_PROVIDED_KEY, undefined);

export const hasVueListener = (
  vnodeProps: Record<string, unknown> | null | undefined,
  camelEvent: string,
): boolean =>
  Boolean(
    vnodeProps &&
      (typeof vnodeProps[camelEvent] === "function" ||
        typeof vnodeProps[`${camelEvent}Once`] === "function"),
  );
