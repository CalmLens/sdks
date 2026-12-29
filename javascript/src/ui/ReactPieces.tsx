"use client";

// A widget's parts as React components, for a layout of the app's own: `Root` runs the widget, and
// each piece inside it is one of the widget's parts, on an element the app can style or replace.
import {
  type ComponentPropsWithoutRef,
  type CSSProperties,
  cloneElement,
  createContext,
  createElement,
  type ElementType,
  type ForwardRefExoticComponent,
  forwardRef,
  type HTMLAttributes,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefAttributes,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { mergeIcons } from "./Icons";
import type { PiecesPreview, WidgetHandle, WidgetLook } from "./MountedWidget";
import { PieceLayout, pieceMarkup } from "./Pieces";
import { type CalmLensContextValue, useCalmLensContext } from "./ReactContext";
import { assignRef, mergeProps } from "./ReactProps";
import { WidgetStyles } from "./ReactStyles";
import type { StyleSheetEntry } from "./ReactStyleTags";
import { serverTheme } from "./ServerTheme";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** What pieces need of the `Root` they're in. */
interface RootValue<W, S> {
  layout: PieceLayout;
  /** The widget as a server draws it, which the page starts from. */
  first: PiecesPreview<S>;
  widget: { readonly current: W | undefined };
}

/** React's names for the attributes HTML spells differently. */
const REACT_NAMES: Record<string, string> = {
  autocomplete: "autoComplete",
  datetime: "dateTime",
  enterkeyhint: "enterKeyHint",
  for: "htmlFor",
  maxlength: "maxLength",
  novalidate: "noValidate",
  readonly: "readOnly",
  referrerpolicy: "referrerPolicy",
  tabindex: "tabIndex",
  value: "defaultValue",
};
const BOOLEANS = /^(?:checked|disabled|hidden|multiple|novalidate|open|readonly|required)$/;

const reactAttributes = (attributes: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(attributes)
      .filter(([name]) => name !== "style")
      .map(([name, value]) => [REACT_NAMES[name] ?? name, BOOLEANS.test(name) ? true : value]),
  );

export interface PieceProps {
  /** Puts the piece on its one child, such as your own button, instead of an element of its own. */
  asChild?: boolean;
  /** What to show inside, in place of what the widget would. */
  children?: ReactNode;
}

export type RootProps<O> = O &
  Omit<HTMLAttributes<HTMLDivElement>, keyof O> & {
    /** Leaves out the stylesheet, so the pieces look only as you style them. */
    unstyled?: boolean;
    /** CSP nonce for the widget's `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
  };

/** Makes a widget's `Root`, and what its pieces are made with. */
export const createWidgetPieces = <
  O extends object,
  S extends object,
  W extends WidgetHandle<O> & { readonly state: S },
  A extends keyof W = never,
>({
  name,
  component,
  optionNames,
  create,
  preview,
  sheets,
  provide,
  theme = (options) => options as WidgetLook,
  actions,
}: {
  /** The widget's `data-cl-widget`. */
  name: string;
  /** The component the pieces hang off, for messages. */
  component: string;
  optionNames: readonly (keyof O)[];
  create: (root: HTMLElement, options: O, layout: PieceLayout) => W;
  /** The widget with no page, for what a server sends. */
  preview: (options: O) => PiecesPreview<S>;
  sheets: readonly StyleSheetEntry[];
  provide?: (context: CalmLensContextValue<File>) => Partial<O>;
  /** What the server's HTML takes its theme from, when that isn't an option. */
  theme?: (options: O) => WidgetLook;
  /** The widget's methods that its hook has. */
  actions: readonly A[];
}) => {
  const names: ReadonlySet<PropertyKey> = new Set<PropertyKey>(optionNames);
  const Context = createContext<RootValue<W, S> | undefined>(undefined);

  /** What the pieces around a piece are for, such as the file an item shows. */
  const Within = createContext<Readonly<Record<string, unknown>>>({});

  const useRoot = (piece: string) => {
    const root = useContext(Context);
    if (!root) throw new Error(`[calmlens] ${piece} must be inside ${component}.Root`);
    return root;
  };

  const Root = forwardRef<HTMLDivElement, RootProps<O>>(function Root(props, ref) {
    const context = useCalmLensContext<File>();
    const given: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      if (value !== undefined) (names.has(key) ? given : rest)[key] = value;
    }
    const { unstyled, styleNonce, style, children, ...attributes } = rest as {
      unstyled?: boolean;
      styleNonce?: string;
      style?: CSSProperties;
      children?: ReactNode;
    };
    const options = {
      ...(context && provide?.(context)),
      theme: context?.theme,
      ...given,
      icons: mergeIcons(context?.icons, (given as WidgetLook).icons),
    } as unknown as O;
    const element = useRef<HTMLDivElement>(null);
    const widget = useRef<W | undefined>(undefined);
    const latest = useRef(options);
    const isNew = useRef(true);
    const [value] = useState<RootValue<W, S>>(() => ({
      layout: new PieceLayout(),
      first: preview(options),
      widget,
    }));
    const [{ scheme, themeStyle }] = useState(() => {
      const { style: first, ...rest } = serverTheme(theme(options));
      return { scheme: rest, themeStyle: first as CSSProperties | undefined };
    });

    // After the pieces inside have found their places, as a child's effects run first.
    useIsomorphicLayoutEffect(() => {
      isNew.current = true;
      widget.current = create(element.current!, latest.current, value.layout);
      value.layout.notify();
      return () => {
        widget.current?.destroy();
        widget.current = undefined;
      };
    }, [value]);
    useIsomorphicLayoutEffect(() => {
      latest.current = options;
      if (isNew.current) isNew.current = false;
      else widget.current?.update(options);
    });

    return (
      <Context.Provider value={value}>
        <WidgetStyles sheets={sheets} unstyled={unstyled} nonce={styleNonce} />
        <div
          {...scheme}
          {...attributes}
          ref={(node) => {
            element.current = node;
            assignRef(ref, node);
          }}
          style={themeStyle ? { ...themeStyle, ...style } : style}
          data-cl-widget={name}
          data-cl-composed=""
        >
          {children}
        </div>
      </Context.Provider>
    );
  }) as unknown as ForwardRefExoticComponent<RootProps<O> & RefAttributes<HTMLDivElement>>;
  Root.displayName = `${component}.Root`;

  /**
   * One part of the widget. `own` names the piece's props that aren't the element's, which it takes
   * from the pieces around it when they aren't given, and `keyOf` makes them the key the widget
   * draws it by.
   */
  const piece = <T extends keyof HTMLElementTagNameMap & ElementType, P extends object = object>(
    part: string,
    label: string,
    tag: T | ((props: P) => T),
    { own = [], keyOf }: { own?: readonly (keyof P)[]; keyOf?: (props: P) => unknown } = {},
  ) => {
    const displayName = `${component}.${label}`;
    type Props = PieceProps & P & Omit<ComponentPropsWithoutRef<T>, keyof P | "children">;
    const Piece = forwardRef<HTMLElementTagNameMap[T], Props>(function Piece(props, ref) {
      const { layout, first } = useRoot(displayName);
      const { asChild, children, ...rest } = props as PieceProps & Record<string, unknown>;
      const around = useContext(Within);
      const mine: Record<string, unknown> = { ...around };
      for (const prop of own as readonly string[]) {
        if (rest[prop] !== undefined) mine[prop] = rest[prop];
        delete rest[prop];
      }
      const within = (node: ReactElement) =>
        own.length ? <Within.Provider value={mine}>{node}</Within.Provider> : node;
      const child =
        asChild && isValidElement(children) ? (children as ReactElement<any>) : undefined;
      if (asChild && !child)
        throw new Error(`[calmlens] ${displayName} with asChild needs one element inside`);
      const inside = child ? child.props.children : children;
      const ownContent = inside !== undefined && inside !== null;
      const key = keyOf?.(mine as P);
      const [drawn] = useState(() => {
        const { attributes, html } = pieceMarkup(first.templates(part, key));
        return { attributes, html: { __html: html }, props: reactAttributes(attributes) };
      });
      const given = child ? { ...rest, ...child.props } : rest;
      const options = {
        name: part,
        key,
        ownContent,
        ownAttributes: new Set(
          Object.keys(given)
            .filter((prop) => given[prop] !== undefined)
            .map((prop) => prop.toLowerCase()),
        ),
        drawn: Object.keys(drawn.attributes),
      };
      const type = typeof tag === "function" ? tag(mine as P) : tag;
      const element = useRef<HTMLElement | null>(null);
      const place = useRef<ReturnType<PieceLayout["add"]> | undefined>(undefined);
      const latest = useRef(options);
      latest.current = options;
      useIsomorphicLayoutEffect(() => {
        if (!element.current) return;
        place.current = layout.add(element.current, latest.current);
        return () => {
          place.current?.remove();
          place.current = undefined;
        };
      }, [layout, ownContent, type]);
      useIsomorphicLayoutEffect(() => place.current?.update(latest.current));

      const childRef = child && ((child.props.ref ?? (child as any).ref) as Ref<HTMLElement>);
      const attach = useMemo(
        () => (node: HTMLElement | null) => {
          element.current = node;
          assignRef(ref as Ref<HTMLElement>, node);
          assignRef(childRef, node);
        },
        [ref, childRef],
      );
      const shared = { ...drawn.props, ...rest };
      const isVoid = type === "input" || type === "img" || type === "textarea";
      if (child)
        return within(
          cloneElement(child, {
            ...mergeProps(shared, child.props),
            ref: attach,
            ...(ownContent || isVoid ? {} : { dangerouslySetInnerHTML: drawn.html }),
          }),
        );
      return within(
        createElement(
          type,
          {
            ...shared,
            key: type,
            ref: attach,
            ...(ownContent || isVoid ? {} : { dangerouslySetInnerHTML: drawn.html }),
          } as never,
          ownContent && !isVoid ? children : undefined,
        ),
      );
    });
    Piece.displayName = displayName;
    return Piece as unknown as ForwardRefExoticComponent<
      Props & RefAttributes<HTMLElementTagNameMap[T]>
    >;
  };

  /** What the widget shows now, and what it can do. */
  const useWidget = (hook: string): S & Pick<W, A> => {
    const { layout, first, widget } = useRoot(hook);
    const state = useSyncExternalStore(
      useMemo(() => (listener: () => void) => layout.subscribe(listener), [layout]),
      () => widget.current?.state ?? first.state,
      () => first.state,
    );
    const methods = useMemo(
      () =>
        Object.fromEntries(
          actions.map((action) => [
            action,
            (...args: unknown[]) =>
              (widget.current?.[action] as ((...args: unknown[]) => unknown) | undefined)?.apply(
                widget.current,
                args,
              ),
          ]),
        ) as Pick<W, A>,
      [widget],
    );
    return useMemo(() => ({ ...state, ...methods }), [state, methods]);
  };

  /**
   * A part that lists things. Its child can be a function that draws each one, and the pieces that
   * makes are for that one, as its `item` prop.
   */
  const list = <T extends keyof HTMLElementTagNameMap & ElementType, I, P extends object = object>(
    part: string,
    label: string,
    tag: T,
    {
      own = [],
      keyOf,
      item,
      items,
      idOf,
    }: {
      own?: readonly (keyof P)[];
      keyOf?: (props: P) => unknown;
      item: string;
      items: (state: S, props: P) => readonly I[];
      idOf: (item: I) => string;
    },
  ) => {
    const displayName = `${component}.${label}`;
    const Piece = piece<T, P>(part, label, tag, { own, keyOf }) as ElementType;
    type Props = P &
      Omit<ComponentPropsWithoutRef<T>, keyof P | "children"> & {
        /** Draws each one yourself, in place of how the widget would. */
        children?: ReactNode | ((item: I) => ReactNode);
      };
    const List = forwardRef<HTMLElementTagNameMap[T], Props>(function List(props, ref) {
      const { children, ...rest } = props as Record<string, unknown>;
      const around = useContext(Within);
      const state = useWidget(displayName);
      const mine: Record<string, unknown> = { ...around };
      for (const prop of own as readonly string[])
        if (rest[prop] !== undefined) mine[prop] = rest[prop];
      return (
        <Piece {...rest} ref={ref}>
          {typeof children === "function"
            ? items(state, mine as P).map((each) => (
                <Within.Provider key={idOf(each)} value={{ ...mine, [item]: each }}>
                  {children(each)}
                </Within.Provider>
              ))
            : children}
        </Piece>
      );
    });
    List.displayName = displayName;
    return List as unknown as ForwardRefExoticComponent<
      Props & RefAttributes<HTMLElementTagNameMap[T]>
    >;
  };

  return { Root, piece, list, useWidget };
};
