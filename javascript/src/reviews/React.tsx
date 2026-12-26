"use client";
// `CalmLensReviews`: CalmLens Reviews for React.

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
import { mergeIcons } from "../ui/Icons";
import { useCalmLensContext } from "../ui/ReactContext";
import { reviewSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { REVIEWS_OPTION_NAMES } from "../ui/reviews";
import type { ReviewsInitialPage } from "../ui/reviews/Preview";
import {
  createReviewsWidget,
  type ReviewsWidget,
  type ReviewsWidgetOptions,
} from "../ui/reviews/Widget";
import { CalmLensReviewsPreview, type CalmLensReviewsPreviewProps } from "./Preview";

export { CalmLensReviewsPreview, type CalmLensReviewsPreviewProps };

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface CalmLensReviewsHandle {
  readonly element: HTMLDivElement | null;
  reload(): void;
}

export type CalmLensReviewsProps = ReviewsWidgetOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | "title"> & {
    unstyled?: boolean;
    styleNonce?: string;
    initialPage?: ReviewsInitialPage;
    className?: string;
    style?: CSSProperties;
  };

const OPTION_NAMES: ReadonlySet<string> = /* @__PURE__ */ new Set(REVIEWS_OPTION_NAMES);

export const CalmLensReviews = /* @__PURE__ */ forwardRef<
  CalmLensReviewsHandle,
  CalmLensReviewsProps
>(function CalmLensReviews(props, ref) {
  const ctx = useCalmLensContext();
  const options: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    (OPTION_NAMES.has(name) ? options : rest)[name] = value;
  }
  const { initialPage, unstyled, styleNonce, className, ...attributes } = rest as Omit<
    CalmLensReviewsProps,
    keyof ReviewsWidgetOptions
  >;
  const rawOptions = options as unknown as ReviewsWidgetOptions;
  const effectiveOptions: ReviewsWidgetOptions = {
    ...rawOptions,
    baseUrl: rawOptions.baseUrl ?? ctx?.baseUrl,
    cdnBaseUrl: rawOptions.cdnBaseUrl ?? ctx?.cdnBaseUrl,
    icons: mergeIcons(ctx?.icons, rawOptions.icons),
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
  const widget = useRef<ReviewsWidget>(undefined);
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
    if (!root.current) return;
    skipFirstUpdate.current = true;
    const mounted = createReviewsWidget(root.current, latest.current, () => {
      setPreview(undefined);
    });
    widget.current = mounted;
    return () => {
      mounted.destroy();
      widget.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (skipFirstUpdate.current) {
      skipFirstUpdate.current = false;
      return;
    }
    widget.current?.update(latest.current);
  });

  return (
    <>
      <WidgetStyles sheets={reviewSheets} unstyled={unstyled} nonce={styleNonce} />
      {showing && (
        <CalmLensReviewsPreview
          page={preview.page}
          messages={effectiveOptions.messages}
          icons={effectiveOptions.icons}
          options={effectiveOptions}
          unstyled
          styleNonce={styleNonce ?? ctx?.styleNonce}
          className={className}
          style={attributes.style}
        />
      )}
      <div
        {...attributes}
        ref={root}
        className={className}
        data-cl-widget="reviews"
        style={showing ? { ...attributes.style, display: "none" } : attributes.style}
      />
    </>
  );
});
