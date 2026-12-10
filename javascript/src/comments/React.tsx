"use client";
// `CalmLensComments`: CalmLens Comments for React. It mounts the shared widget from `calmlens/ui`
// into its element once it is in the page.

import { type CSSProperties, type HTMLAttributes, useEffect, useRef } from "react";
import { COMMENTS_OPTION_NAMES } from "../ui/comments";
import {
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
} from "../ui/comments/Widget";
import { CALMLENS_STYLES, CALMLENS_STYLES_ID } from "../ui/Styles";

export type CalmLensCommentsProps = CommentsWidgetOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | "title"> & {
    /** Leaves out the stylesheet the widget renders, so you can style the `calmlens-*` classes. */
    unstyled?: boolean;
    className?: string;
    style?: CSSProperties;
  };

const OPTION_NAMES: ReadonlySet<string> = new Set(COMMENTS_OPTION_NAMES);

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token` or `getToken`, or by email), likes, reports, live updates and the
 * commenter's own account.
 */
export function CalmLensComments(props: CalmLensCommentsProps) {
  const options: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    (OPTION_NAMES.has(name) ? options : rest)[name] = value;
  }
  const { unstyled, className, ...attributes } = rest as Omit<
    CalmLensCommentsProps,
    keyof CommentsWidgetOptions
  >;
  const root = useRef<HTMLDivElement>(null);
  const widget = useRef<CommentsWidget>(undefined);
  const latest = useRef(options as unknown as CommentsWidgetOptions);
  latest.current = options as unknown as CommentsWidgetOptions;

  useEffect(() => {
    const mounted = createCommentsWidget(root.current!, latest.current);
    widget.current = mounted;
    return () => {
      mounted.destroy();
      widget.current = undefined;
    };
  }, []);
  // Every render: the thread loads again only when the site, thread or sort changed.
  useEffect(() => widget.current?.update(latest.current));

  return (
    <>
      {unstyled ? null : (
        <style href={CALMLENS_STYLES_ID} precedence="calmlens">
          {CALMLENS_STYLES}
        </style>
      )}
      {/* The widget owns the element's children; React renders none. */}
      <div
        {...attributes}
        ref={root}
        className={className ? `calmlens-comments ${className}` : "calmlens-comments"}
      />
    </>
  );
}
