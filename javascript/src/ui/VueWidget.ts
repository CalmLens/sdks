import {
  type DefineComponent,
  defineComponent,
  h,
  markRaw,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { mergeClassNames } from "./ClassNames";
import { mergeIcons } from "./Icons";
import { localeCode, localeDirection } from "./Locale";
import type { WidgetHandle, WidgetLook } from "./MountedWidget";
import { serverTheme } from "./ServerTheme";
import { toTrustedHtml } from "./TrustedHtml";
import { type CalmLensVueProvidedOptions, useCalmLensProvided } from "./VueContext";

/**
 * Makes a Vue component of a widget. Its options are props, so `onSend` can be written as
 * `@send`, and a template ref has its methods.
 */
export const createWidgetComponent = <
  O extends WidgetLook,
  W extends WidgetHandle<O>,
  M extends keyof W,
>({
  name,
  displayName,
  optionNames,
  booleans = [],
  raw = [],
  create,
  methods,
  preview,
  provide,
  attributes,
}: {
  name: string;
  displayName: string;
  optionNames: readonly (keyof O)[];
  /** Options that can be written as an attribute with no value. */
  booleans?: readonly (keyof O)[];
  /** Options that aren't plain data, whose insides Vue shouldn't watch. */
  raw?: readonly (keyof O)[];
  create: (root: HTMLElement, options: O) => W;
  methods: readonly M[];
  preview?: (options: O) => string;
  provide?: (context: CalmLensVueProvidedOptions<any>) => Partial<O>;
  /** What the widget sets on its own element, for the first render to have. */
  attributes?: (options: O) => Record<string, string | undefined>;
}): DefineComponent<O, Pick<W, M>> =>
  defineComponent({
    name: displayName,
    props: Object.fromEntries(
      optionNames.map((option) => [
        option,
        { type: booleans.includes(option) ? Boolean : null, default: undefined },
      ]),
    ) as never,
    setup(props: Record<string, unknown>, { expose }) {
      const provided = useCalmLensProvided();
      const root = ref<HTMLElement>();
      let widget: W | undefined;
      const options = (): O => {
        const context = provided?.value;
        const given = Object.fromEntries(
          Object.entries(props)
            .filter(([, value]) => value !== undefined)
            // A reactive list changes in place, and the widget compares it with what it had.
            .map(([key, value]) => [key, Array.isArray(value) ? [...value] : value]),
        );
        return {
          ...(context && provide?.(context)),
          theme: context?.theme,
          locale: context?.locale,
          ...given,
          icons: mergeIcons(context?.icons, (given as WidgetLook).icons),
          classNames: mergeClassNames(context?.classNames, (given as WidgetLook).classNames),
        } as unknown as O;
      };
      onMounted(() => {
        widget = create(root.value!, options());
      });
      watch(
        () => [
          Object.entries(props).map(([name, value]) =>
            value && raw.includes(name as keyof O) ? markRaw(value) : value,
          ),
          provided?.value,
        ],
        () => widget?.update(options()),
        { deep: true },
      );
      onBeforeUnmount(() => {
        widget?.destroy();
        widget = undefined;
      });
      expose(
        Object.fromEntries(
          methods.map((method) => [
            method,
            (...args: unknown[]) =>
              (widget?.[method] as ((...args: unknown[]) => unknown) | undefined)?.apply(
                widget,
                args,
              ),
          ]),
        ),
      );
      const first = options();
      const innerHTML = preview ? toTrustedHtml(preview(first)) : "";
      const theme = serverTheme(first);
      return () =>
        h("div", {
          ref: root,
          "data-cl-widget": name,
          class: first.classNames?.root || undefined,
          lang: localeCode(first.locale),
          dir: localeDirection(first.locale),
          ...theme,
          ...attributes?.(options()),
          innerHTML,
        });
    },
  }) as unknown as DefineComponent<O, Pick<W, M>>;
