"use client";

import {
  type CSSProperties,
  type ForwardRefExoticComponent,
  forwardRef,
  type HTMLAttributes,
  type RefAttributes,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { mergeIcons } from "./Icons";
import type { WidgetHandle, WidgetLook } from "./MountedWidget";
import { type CalmLensContextValue, useCalmLensContext } from "./ReactContext";
import { WidgetStyles } from "./ReactStyles";
import type { StyleSheetEntry } from "./ReactStyleTags";

export type WidgetProps<O> = O &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | keyof O> & {
    /** Leaves out the stylesheet, so you can style the `data-cl-part` attributes yourself. */
    unstyled?: boolean;
    /** CSP nonce for the widget's `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
    className?: string;
    style?: CSSProperties;
  };

/** Makes a React component of a widget: its options are props, and a ref has its methods. */
export const createWidgetComponent = <
  O extends WidgetLook,
  W extends WidgetHandle<O>,
  M extends keyof W,
>({
  name,
  displayName,
  optionNames,
  create,
  methods,
  sheets,
  preview,
  provide,
}: {
  /** The widget's `data-cl-widget`. */
  name: string;
  displayName: string;
  optionNames: readonly (keyof O)[];
  create: (root: HTMLElement, options: O) => W;
  methods: readonly M[];
  sheets: readonly StyleSheetEntry[];
  /** The HTML shown until the widget mounts. */
  preview?: (options: O) => string;
  /** Options the nearest provider gives, beyond how the widget looks. */
  provide?: (context: CalmLensContextValue<File>) => Partial<O>;
}): ForwardRefExoticComponent<WidgetProps<O> & RefAttributes<Pick<W, M>>> => {
  const names: ReadonlySet<PropertyKey> = new Set<PropertyKey>(optionNames);
  const Component = forwardRef<Pick<W, M>, WidgetProps<O>>(function Widget(props, ref) {
    const context = useCalmLensContext<File>();
    const given: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      if (value !== undefined) (names.has(key) ? given : rest)[key] = value;
    }
    const { unstyled, styleNonce, ...attributes } = rest as {
      unstyled?: boolean;
      styleNonce?: string;
    };
    const look = given as WidgetLook;
    const options = {
      ...(context && provide?.(context)),
      theme: context?.theme,
      ...given,
      icons: mergeIcons(context?.icons, look.icons),
    } as unknown as O;

    const root = useRef<HTMLDivElement>(null);
    const widget = useRef<W>(undefined);
    const latest = useRef(options);
    const isNew = useRef(true);
    // The mounted widget owns what's inside from then on. React sets it again for a new object, even
    // with the same HTML, so this one is kept.
    const [html] = useState(() => ({ __html: preview?.(options) ?? "" }));

    useImperativeHandle(ref, () => {
      const handle = {} as Pick<W, M>;
      for (const method of methods)
        handle[method] = ((...args: unknown[]) =>
          (widget.current?.[method] as ((...args: unknown[]) => unknown) | undefined)?.apply(
            widget.current,
            args,
          )) as W[M];
      return handle;
    }, []);

    useEffect(() => {
      isNew.current = true;
      widget.current = create(root.current!, latest.current);
      return () => {
        widget.current?.destroy();
        widget.current = undefined;
      };
    }, []);

    useEffect(() => {
      latest.current = options;
      if (isNew.current) isNew.current = false;
      else widget.current?.update(options);
    });

    return (
      <>
        <WidgetStyles sheets={sheets} unstyled={unstyled} nonce={styleNonce} />
        <div {...attributes} ref={root} dangerouslySetInnerHTML={html} data-cl-widget={name} />
      </>
    );
  });
  Component.displayName = displayName;
  return Component as unknown as ForwardRefExoticComponent<
    WidgetProps<O> & RefAttributes<Pick<W, M>>
  >;
};
