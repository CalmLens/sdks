"use client";
// `CalmLensComments`: CalmLens Comments for React. It mounts the shared widget from `calmlens/ui`
// into its element once it is in the page.

import {
  type CSSProperties,
  forwardRef,
  type HTMLAttributes,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { mergeClassNames } from "../ui/ClassNames";
import { COMMENTS_OPTION_NAMES } from "../ui/comments";
import {
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
} from "../ui/comments/Widget";
import { mergeIcons } from "../ui/Icons";
import { useCalmLensContext } from "../ui/ReactContext";
import { commentSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { WidgetErrorBoundary } from "../ui/ReactWidget";
import type { CommentsInitialPage } from "../ui/ServerPreview";
import { commentsPieces } from "./Pieces";
import { CalmLensCommentsPreview, type CalmLensCommentsPreviewProps } from "./Preview";

export { CalmLensCommentsPreview, type CalmLensCommentsPreviewProps };

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface CalmLensCommentsHandle {
  readonly element: HTMLDivElement | null;
  reload(): void;
}

export type CalmLensCommentsProps = CommentsWidgetOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | "title"> & {
    /** Leaves out the stylesheet the widget renders, so you can style the `[data-cl-widget="comments"]` attributes. */
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
    /** Render an anonymous first page in the server HTML while the reader's thread loads. */
    initialPage?: CommentsInitialPage;
    className?: string;
    style?: CSSProperties;
  };

const OPTION_NAMES: ReadonlySet<string> = /* @__PURE__ */ new Set(COMMENTS_OPTION_NAMES);

/** The thread with its own layout. */
const StyledComments = /* @__PURE__ */ forwardRef<CalmLensCommentsHandle, CalmLensCommentsProps>(
  function CalmLensComments(props, ref) {
    const ctx = useCalmLensContext();
    const options: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props)) {
      (OPTION_NAMES.has(name) ? options : rest)[name] = value;
    }
    const { initialPage, unstyled, styleNonce, className, ...attributes } = rest as Omit<
      CalmLensCommentsProps,
      keyof CommentsWidgetOptions
    >;
    const rawOptions = options as unknown as CommentsWidgetOptions;
    const effectiveOptions: CommentsWidgetOptions = {
      ...rawOptions,
      baseUrl: rawOptions.baseUrl ?? ctx?.baseUrl,
      cdnBaseUrl: rawOptions.cdnBaseUrl ?? ctx?.cdnBaseUrl,
      icons: mergeIcons(ctx?.icons, rawOptions.icons),
      classNames: mergeClassNames(ctx?.classNames, rawOptions.classNames),
      locale: rawOptions.locale ?? ctx?.locale,
    };

    // Without a page, it says it's loading
    const [preview, setPreview] = useState<
      | (Pick<typeof props, "projectId" | "namespace" | "thread" | "sort"> & {
          page: typeof initialPage;
        })
      | undefined
    >(() => ({
      page: initialPage,
      projectId: props.projectId,
      namespace: props.namespace,
      thread: props.thread,
      sort: props.sort,
    }));
    const showing =
      preview &&
      preview.projectId === props.projectId &&
      preview.namespace === props.namespace &&
      preview.thread === props.thread &&
      preview.sort === props.sort;
    const root = useRef<HTMLDivElement>(null);
    const widget = useRef<CommentsWidget>(undefined);
    const skipFirstUpdate = useRef(true);
    const latest = useRef(effectiveOptions);

    useImperativeHandle(
      ref,
      () => ({
        get element() {
          return root.current;
        },
        reload() {
          widget.current?.reload();
        },
      }),
      [],
    );

    useIsomorphicLayoutEffect(() => {
      latest.current = effectiveOptions;
    });

    useEffect(() => {
      skipFirstUpdate.current = true;
      const mounted = createCommentsWidget(root.current!, latest.current, () =>
        setPreview(undefined),
      );
      widget.current = mounted;
      return () => {
        mounted.destroy();
        widget.current = undefined;
      };
    }, []);

    // Every render: the thread loads again only when the project, thread or sort changed.
    useEffect(() => {
      if (skipFirstUpdate.current) {
        skipFirstUpdate.current = false;
        return;
      }
      widget.current?.update(latest.current);
    });

    const mergedClassName = [className, effectiveOptions.classNames?.root]
      .filter(Boolean)
      .join(" ");
    return (
      <WidgetErrorBoundary name="comments" onError={effectiveOptions.onError}>
        <WidgetStyles sheets={commentSheets} unstyled={unstyled} nonce={styleNonce} />
        {showing && (
          <CalmLensCommentsPreview
            page={preview.page}
            messages={props.messages}
            options={effectiveOptions}
            unstyled
            nonce={styleNonce ?? ctx?.styleNonce}
          />
        )}
        {/* The widget owns the element's children; React renders none. */}
        <div
          {...attributes}
          ref={root}
          style={showing ? { ...attributes.style, display: "none" } : attributes.style}
          className={mergedClassName || undefined}
          data-cl-widget="comments"
        />
      </WidgetErrorBoundary>
    );
  },
);

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token`, `getToken`, or `tokenUrl`, or by email), likes, reports, live updates and the
 * author's own account.
 *
 * For a layout of your own, put its pieces inside `CalmLensComments.Root`.
 */
export const CalmLensComments = /* @__PURE__ */ Object.assign(StyledComments, commentsPieces);

export {
  type CommentsItemProps,
  type UseCalmLensCommentsResult,
  useCalmLensComments,
} from "./Pieces";
