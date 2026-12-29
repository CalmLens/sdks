"use client";

import {
  Component,
  type CSSProperties,
  type ForwardRefExoticComponent,
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  type RefAttributes,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { mergeClassNames } from "./ClassNames";
import { mergeIcons } from "./Icons";
import { localeCode, localeDirection } from "./Locale";
import type { WidgetHandle, WidgetLook } from "./MountedWidget";
import { type CalmLensContextValue, useCalmLensContext } from "./ReactContext";
import { WidgetStyles } from "./ReactStyles";
import type { StyleSheetEntry } from "./ReactStyleTags";
import { serverTheme } from "./ServerTheme";

interface WidgetErrorBoundaryProps {
  name: string;
  onError?: (error: unknown) => void;
  children: ReactNode;
}

interface WidgetErrorBoundaryState {
  hasError: boolean;
}

/** Isolates unexpected render errors inside a CalmLens widget from the host React tree. */
export class WidgetErrorBoundary extends Component<
  WidgetErrorBoundaryProps,
  WidgetErrorBoundaryState
> {
  state: WidgetErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): WidgetErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    const { onError } = this.props;
    if (onError) {
      try {
        onError(error);
      } catch {}
    } else if (typeof console !== "undefined") {
      console.error("[calmlens] Widget render failed:", error);
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div data-cl-widget={this.props.name}>
          <div data-cl-notice="error" role="alert">
            <p>Something went wrong.</p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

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
  attributes: ownAttributes,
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
  /** What the widget sets on its own element, for the first render to have. */
  attributes?: (options: O) => Record<string, string | undefined>;
}): ForwardRefExoticComponent<WidgetProps<O> & RefAttributes<Pick<W, M>>> => {
  const names: ReadonlySet<PropertyKey> = new Set<PropertyKey>(optionNames);
  const Component = forwardRef<Pick<W, M>, WidgetProps<O>>(function Widget(props, ref) {
    const context = useCalmLensContext<File>();
    const given: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      if (value !== undefined) (names.has(key) ? given : rest)[key] = value;
    }
    const { unstyled, styleNonce, style, className, ...attributes } = rest as {
      unstyled?: boolean;
      styleNonce?: string;
      style?: CSSProperties;
      className?: string;
    };
    const look = given as WidgetLook;
    const options = {
      ...(context && provide?.(context)),
      theme: context?.theme,
      locale: context?.locale,
      ...given,
      icons: mergeIcons(context?.icons, look.icons),
      classNames: mergeClassNames(context?.classNames, look.classNames),
    } as unknown as O;
    const mergedClassName = [className, (options as WidgetLook).classNames?.root]
      .filter(Boolean)
      .join(" ");
    const resolvedLang = localeCode((options as WidgetLook).locale);
    const resolvedDir = localeDirection((options as WidgetLook).locale);

    const root = useRef<HTMLDivElement>(null);
    const widget = useRef<W>(undefined);
    const latest = useRef(options);
    const isNew = useRef(true);
    // The mounted widget owns what's inside, and its theme, from then on. React sets the HTML again
    // for a new object, even with the same HTML, so this one is kept.
    const [{ html, scheme, themeStyle }] = useState(() => {
      const { style, ...first } = serverTheme(options);
      return {
        html: { __html: preview?.(options) ?? "" },
        scheme: first,
        themeStyle: style as CSSProperties | undefined,
      };
    });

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
      <WidgetErrorBoundary name={name} onError={(options as WidgetLook).onError}>
        <WidgetStyles sheets={sheets} unstyled={unstyled} nonce={styleNonce} />
        <div
          {...scheme}
          {...ownAttributes?.(options)}
          {...attributes}
          lang={resolvedLang ?? (attributes as { lang?: string }).lang}
          dir={resolvedDir ?? (attributes as { dir?: string }).dir}
          className={mergedClassName || undefined}
          ref={root}
          style={themeStyle ? { ...themeStyle, ...style } : style}
          dangerouslySetInnerHTML={html}
          data-cl-widget={name}
        />
      </WidgetErrorBoundary>
    );
  });
  Component.displayName = displayName;
  return Component as unknown as ForwardRefExoticComponent<
    WidgetProps<O> & RefAttributes<Pick<W, M>>
  >;
};
