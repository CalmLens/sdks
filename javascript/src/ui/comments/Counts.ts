import { type CommentsApiOptions, getCommentCounts } from "./Api";
import { type CommentsMessages, formatCommentsMessage, resolveCommentsMessages } from "./Messages";

/** The attribute that names an element's thread for `fillCommentCounts`. */
export const COMMENT_COUNT_ATTRIBUTE = "data-calmlens-comment-count";

/**
 * Fills every element under `root` that has `data-calmlens-comment-count="<thread key>"` with that
 * thread's comment count, such as "12 comments", for article lists. One request covers up to 50
 * threads. Resolves with the counts by thread key.
 */
export const fillCommentCounts = async (
  options: CommentsApiOptions & {
    root?: ParentNode;
    messages?: Partial<CommentsMessages>;
  },
): Promise<Record<string, number>> => {
  const root = options.root ?? document;
  const elements = [...root.querySelectorAll<HTMLElement>(`[${COMMENT_COUNT_ATTRIBUTE}]`)];
  const threads = elements
    .map((element) => element.getAttribute(COMMENT_COUNT_ATTRIBUTE) ?? "")
    .filter(Boolean);
  if (!threads.length) return {};
  const counts = await getCommentCounts({ ...options, threads });
  const messages = resolveCommentsMessages(options.messages);
  for (const element of elements) {
    const count = counts[element.getAttribute(COMMENT_COUNT_ATTRIBUTE) ?? ""];
    if (count === undefined) continue;
    element.textContent =
      count === 1
        ? messages.commentCountOne
        : formatCommentsMessage(messages.commentCount, { count });
  }
  return counts;
};
