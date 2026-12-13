"use client";
// `CalmLensComments`: CalmLens Comments for React. It mounts the shared widget from `calmlens/ui`
// into its element once it is in the page.

import { type CSSProperties, type HTMLAttributes, useEffect, useRef, useState } from "react";
import { COMMENTS_OPTION_NAMES, type CommentsMessages } from "../ui/comments";
import {
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
} from "../ui/comments/Widget";
import { commentSheets, WidgetStyles } from "../ui/ReactStyles";
import { type CommentsInitialPage, renderCommentsPreview } from "../ui/ServerPreview";

/** The public, read-only part of a thread. No browser or API access required. */
export function CalmLensCommentsPreview({
  page,
  messages,
  unstyled,
}: {
  page: CommentsInitialPage;
  messages?: Partial<CommentsMessages>;
  unstyled?: boolean;
}) {
  return (
    <>
      <WidgetStyles sheets={commentSheets} unstyled={unstyled} />
      <div
        className="calmlens-comments"
        dangerouslySetInnerHTML={{ __html: renderCommentsPreview(page, messages) }}
      />
    </>
  );
}

export type CalmLensCommentsProps = CommentsWidgetOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | "title"> & {
    /** Leaves out the stylesheet the widget renders, so you can style the `calmlens-*` classes. */
    unstyled?: boolean;
    /** Render an anonymous first page in the server HTML while the reader's thread loads. */
    initialPage?: CommentsInitialPage;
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
  const { initialPage, unstyled, className, ...attributes } = rest as Omit<
    CalmLensCommentsProps,
    keyof CommentsWidgetOptions
  >;
  const [preview, setPreview] = useState(
    () =>
      initialPage && {
        page: initialPage,
        project: props.project,
        namespace: props.namespace,
        thread: props.thread,
        sort: props.sort,
      },
  );
  const showing =
    preview &&
    preview.project === props.project &&
    preview.namespace === props.namespace &&
    preview.thread === props.thread &&
    preview.sort === props.sort;
  const root = useRef<HTMLDivElement>(null);
  const widget = useRef<CommentsWidget>(undefined);
  const skipFirstUpdate = useRef(true);
  const latest = useRef(options as unknown as CommentsWidgetOptions);
  latest.current = options as unknown as CommentsWidgetOptions;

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

  return (
    <>
      <WidgetStyles sheets={commentSheets} unstyled={unstyled} />
      {showing && (
        <CalmLensCommentsPreview page={preview.page} messages={props.messages} unstyled />
      )}
      {/* The widget owns the element's children; React renders none. */}
      <div
        {...attributes}
        ref={root}
        style={showing ? { ...attributes.style, display: "none" } : attributes.style}
        className={className ? `calmlens-comments ${className}` : "calmlens-comments"}
      />
    </>
  );
}
