import { type CommentsApiOptions, getCommentCounts } from "./Api";
import { type CommentsMessages, formatCommentsMessage, resolveCommentsMessages } from "./Messages";

/** The attribute that names an element's thread for `fillCommentCounts`. */
export const COMMENT_COUNT_ATTRIBUTE = "data-calmlens-comment-count";

/**
 * Formats a count using `Intl.PluralRules` and `Intl.NumberFormat`, falling back to
 * `commentCountOne` (when `count === 1`) and `commentCount`.
 */
export const formatPluralCount = (
  count: number,
  messages: CommentsMessages,
  keys: { singular: keyof CommentsMessages; plural: keyof CommentsMessages },
  lang?: string,
): string => {
  const formattedCount = (() => {
    try {
      return new Intl.NumberFormat(lang).format(count);
    } catch {
      return String(count);
    }
  })();
  try {
    const category = new Intl.PluralRules(lang).select(count);
    const variantKey = `${String(keys.plural)}:${category}`;
    if (Object.hasOwn(messages, variantKey)) {
      return formatCommentsMessage(messages[variantKey]!, { count: formattedCount });
    }
  } catch {
    // Fallback to binary check.
  }
  return count === 1
    ? formatCommentsMessage(messages[keys.singular]!, { count: formattedCount })
    : formatCommentsMessage(messages[keys.plural]!, { count: formattedCount });
};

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
  const lang =
    typeof document !== "undefined" ? document.documentElement?.lang || undefined : undefined;
  for (const element of elements) {
    const count = counts[element.getAttribute(COMMENT_COUNT_ATTRIBUTE) ?? ""];
    if (count === undefined) continue;
    const elLang = element.closest?.("[lang]")?.getAttribute("lang") || lang;
    element.textContent = formatPluralCount(
      count,
      messages,
      { singular: "commentCountOne", plural: "commentCount" },
      elLang,
    );
  }
  return counts;
};
