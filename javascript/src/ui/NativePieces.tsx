"use client";

// Pieces for the components that React draws itself, the uploader and the asset. They work as the
// other widgets' do. The finished component and the pieces are made from the same parts.
import {
  Children,
  type ComponentPropsWithoutRef,
  cloneElement,
  createContext,
  createElement,
  type ElementType,
  type ForwardRefExoticComponent,
  forwardRef,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefAttributes,
  useContext,
  useMemo,
} from "react";
import type { PieceProps } from "./ReactPieces";
import { assignRef, mergeProps } from "./ReactProps";

/** What goes on a part's element, and inside it. */
export interface Part {
  attributes: Record<string, unknown>;
  children?: ReactNode;
}

/** A part in the finished component's layout. */
export const drawPart = (tag: ElementType, part: Part | undefined) =>
  part && createElement(tag, part.attributes, part.children);

const hasText = (node: ReactNode): boolean =>
  Children.toArray(node).some((child) =>
    isValidElement<{ children?: ReactNode }>(child)
      ? hasText(child.props.children)
      : String(child).trim() !== "",
  );

/** What the stylesheet goes by, which leaves an element the app placed as the app styles it. */
const LOOK = ["data-cl-part", "data-cl-button", "data-cl-size"];

export const createNativePieces = <V,>(component: string) => {
  const Context = createContext<V | undefined>(undefined);
  /** What the pieces around a piece are for, such as the file an item shows. */
  const Within = createContext<Readonly<Record<string, unknown>>>({});

  const useRoot = (name: string): V => {
    const value = useContext(Context);
    if (!value) throw new Error(`[calmlens] ${name} must be inside ${component}.Root`);
    return value;
  };

  /**
   * One part of the component. `own` names the piece's props that aren't the element's, which it
   * takes from the pieces around it when they aren't given.
   */
  const piece = <T extends keyof HTMLElementTagNameMap & ElementType, P extends object = object>(
    label: string,
    tag: T,
    part: (value: V, props: P) => Part | undefined,
    own: readonly (keyof P)[] = [],
  ) => {
    const displayName = `${component}.${label}`;
    type Props = PieceProps & P & Omit<ComponentPropsWithoutRef<T>, keyof P | "children">;
    const Piece = forwardRef<HTMLElementTagNameMap[T], Props>(function Piece(props, ref) {
      const value = useRoot(displayName);
      const { asChild, children, ...rest } = props as PieceProps & Record<string, unknown>;
      const mine: Record<string, unknown> = { ...useContext(Within) };
      for (const prop of own as readonly string[]) {
        if (rest[prop] !== undefined) mine[prop] = rest[prop];
        delete rest[prop];
      }
      const child =
        asChild && isValidElement(children) ? (children as ReactElement<any>) : undefined;
      if (asChild && !child)
        throw new Error(`[calmlens] ${displayName} with asChild needs one element inside`);
      const childRef = child && ((child.props.ref ?? (child as any).ref) as Ref<HTMLElement>);
      const attach = useMemo(
        () => (node: HTMLElement | null) => {
          assignRef(ref as Ref<HTMLElement>, node);
          assignRef(childRef, node);
        },
        [ref, childRef],
      );
      const drawn = part(value, mine as P);
      if (!drawn) return null;
      const attributes: Record<string, unknown> = {
        "data-cl-piece": drawn.attributes["data-cl-part"],
        ...drawn.attributes,
      };
      for (const name of LOOK) delete attributes[name];
      const inside = child ? child.props.children : children;
      const ownContent = inside !== undefined && inside !== null;
      if (ownContent) {
        delete attributes.dangerouslySetInnerHTML;
        // The app's own words name a button, and a label would hide them from a screen reader.
        if ((child?.type ?? tag) === "button" && hasText(inside)) {
          delete attributes["aria-label"];
          delete attributes.title;
        }
      }
      const shared = mergeProps(attributes, rest);
      const content = ownContent ? inside : drawn.children;
      const node = child
        ? cloneElement(child, { ...mergeProps(shared, child.props), ref: attach }, content)
        : createElement(tag, { ...shared, ref: attach } as never, content);
      return own.length ? <Within.Provider value={mine}>{node}</Within.Provider> : node;
    });
    Piece.displayName = displayName;
    return Piece as unknown as ForwardRefExoticComponent<
      Props & RefAttributes<HTMLElementTagNameMap[T]>
    >;
  };

  /**
   * A part that lists things. Its child can be a function that draws each one, and the pieces that
   * makes are for that one, as its `item` prop.
   */
  const list = <T extends keyof HTMLElementTagNameMap & ElementType, I>(
    label: string,
    tag: T,
    part: (value: V) => Part | undefined,
    {
      item,
      items,
      idOf,
    }: { item: string; items: (value: V) => readonly I[]; idOf: (item: I) => string },
  ) => {
    const displayName = `${component}.${label}`;
    const Piece = piece<T>(label, tag, part) as ElementType;
    type Props = Omit<ComponentPropsWithoutRef<T>, "children"> & {
      /** Draws each one yourself, in place of how the component would. */
      children?: ReactNode | ((item: I) => ReactNode);
    };
    const List = forwardRef<HTMLElementTagNameMap[T], Props>(function List(props, ref) {
      const { children, ...rest } = props as { children?: ReactNode | ((item: I) => ReactNode) };
      const value = useRoot(displayName);
      return (
        <Piece {...rest} ref={ref}>
          {typeof children === "function"
            ? items(value).map((each) => (
                <Within.Provider key={idOf(each)} value={{ [item]: each }}>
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

  return { Provider: Context.Provider, useRoot, piece, list };
};
