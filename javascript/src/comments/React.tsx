"use client";
// `CalmLensComments`: CalmLens Comments for React. It mounts the shared widget from `calmlens/ui`
// into its element once it is in the page.

import { type CSSProperties, type HTMLAttributes, useEffect, useRef, useState } from "react";
import {
  COMMENTS_OPTION_NAMES,
  type CommentsMessages,
  formatCommentsMessage,
  resolveCommentsMessages,
} from "../ui/comments";
import {
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
} from "../ui/comments/Widget";
import { CALMLENS_STYLES, CALMLENS_STYLES_ID } from "../ui/Styles";

interface PublicComment {
  id: string;
  author: { name: string };
  body: string | null;
  status: string;
  replies?: readonly PublicComment[];
}

/** A public first page, read without a commenter's session. */
export interface CommentsInitialPage {
  thread: { commentCount: number };
  comments: readonly PublicComment[];
}

function commentList(comments: readonly PublicComment[], messages: CommentsMessages, depth = 0) {
  return (
    <ol className="calmlens-comments__list" data-depth={depth}>
      {comments.map((comment) => {
        const visible =
          comment.body !== null && (comment.status === "published" || comment.status === "limited");
        if (!visible && !comment.replies?.length) return null;
        const author = visible
          ? comment.author.name
          : comment.status === "deleted"
            ? messages.deletedPlaceholder
            : messages.removedPlaceholder;
        return (
          <li key={comment.id}>
            <article
              className="calmlens-comment"
              aria-label={author}
              data-comment-id={comment.id}
              data-status={comment.status}
            >
              <header className="calmlens-comment__header">
                <span className="calmlens-comment__author">{author}</span>
              </header>
              {visible && <p className="calmlens-comment__body">{comment.body}</p>}
            </article>
            {comment.replies?.length ? commentList(comment.replies, messages, depth + 1) : null}
          </li>
        );
      })}
    </ol>
  );
}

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
  const m = resolveCommentsMessages(messages);
  const count = page.thread.commentCount;
  return (
    <div className="calmlens-comments">
      {!unstyled && (
        <style href={CALMLENS_STYLES_ID} precedence="calmlens">
          {CALMLENS_STYLES}
        </style>
      )}
      <div className="calmlens-comments__content">
        <div className="calmlens-comments__header">
          <h2 className="calmlens-comments__title">
            {count === 1 ? m.commentCountOne : formatCommentsMessage(m.commentCount, { count })}
          </h2>
        </div>
        {commentList(page.comments, m)}
      </div>
    </div>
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
        site: props.site,
        thread: props.thread,
        sort: props.sort,
      },
  );
  const showing =
    preview &&
    preview.site === props.site &&
    preview.thread === props.thread &&
    preview.sort === props.sort;
  const root = useRef<HTMLDivElement>(null);
  const widget = useRef<CommentsWidget>(undefined);
  const latest = useRef(options as unknown as CommentsWidgetOptions);
  latest.current = options as unknown as CommentsWidgetOptions;

  useEffect(() => {
    const mounted = createCommentsWidget(root.current!, latest.current, () =>
      setPreview(undefined),
    );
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
