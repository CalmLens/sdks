import { subscribeToComments } from "./ui/comments/Live";
// CalmLens Comments in a React Native app: `CalmLensComments` shows a thread with the comments
// widget's API client, messages and rules, drawn with React Native's own views and no native modules.
// Apps send no `Origin`, so the site must turn on `nativeApps`; readers sign in with a commenter
// token from the app's server (`getToken`), and the site's human check runs in the app's WebView.

import {
  type ComponentType,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Image,
  Linking,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";
import {
  COMMENT_ATTACHMENTS_MAX,
  COMMENT_BODY_MAX_LENGTH,
  COMMENT_MAX_DEPTH,
} from "./contract/Comments";
import { type HumanCheckRequiredDetails, humanCheckAppearance } from "./contract/HumanCheck";
import { useNativeTheme } from "./NativeTheme";
import {
  COMMENTS_BRANDING_URL,
  type Commenter,
  type CommentSort,
  CommentsApi,
  CommentsApiError,
  type CommentsFetch,
  humanCheckRequired,
  type WidgetComment,
  type WidgetCommentPage,
} from "./ui/comments/Api";
import { DEFAULT_COMMENTS_CDN_BASE_URL } from "./ui/comments/HumanCheck";
import {
  type CommentsMessages,
  commentsErrorMessage,
  formatCommentsMessage,
  resolveCommentsMessages,
} from "./ui/comments/Messages";
import type { CalmLensTheme } from "./ui/Theme";
import type { UploadControllerOptions, UploadFile } from "./ui/UploadController";

/** What the human check needs from your WebView: `react-native-webview`'s `WebView` fits. */
export interface HumanCheckWebViewProps {
  source: { uri: string };
  onMessage: (event: { nativeEvent: { data: string } }) => void;
  style?: StyleProp<ViewStyle>;
  /** Turnstile needs JavaScript and storage. */
  javaScriptEnabled?: boolean;
  domStorageEnabled?: boolean;
  /** The human check's accessible name. */
  accessibilityLabel?: string;
}

/** A commenter token for your app's signed-in user, or nothing when they're signed out. */
export type NativeCommenterTokenSource = () =>
  | string
  | null
  | undefined
  | Promise<string | null | undefined>;

export interface CalmLensCommentsProps {
  live?: boolean;
  WebSocket?: typeof WebSocket;
  /** Opens the app's image/video picker for comment and reply attachments. */
  pick?: import("./react-native").PickFiles;
  createUploadClient?: UploadControllerOptions<UploadFile>["createClient"];
  icons?: import("./react-native").NativeWidgetIcons;
  /** The site's ID, `site_…`. Its `nativeApps` setting must be on. */
  site: string;
  /** Your identifier for the thread, such as an article ID: the same one your website uses. */
  thread: string;
  /** The thread's web page, used in reply emails. */
  url?: string;
  /** The thread's title. */
  title?: string;
  /**
   * Returns a commenter token your server signed for the app's signed-in user, or nothing when
   * signed out. Called when the thread opens and when the reader presses Sign in.
   */
  getToken?: NativeCommenterTokenSource;
  /** The reader pressed Sign in and `getToken` gave no token: show your app's sign-in. */
  onSignInRequest?: () => void;
  /**
   * `react-native-webview`'s `WebView` (or any component with its `source` and `onMessage`), to
   * show the site's human check before a reader posts. Without it, posting on a site whose
   * human check is on fails.
   */
  WebView?: ComponentType<HumanCheckWebViewProps>;
  /** The order the thread opens in, instead of the site's. */
  sort?: CommentSort;
  /** Replaces some or all of the text the component shows. */
  messages?: Partial<CommentsMessages>;
  /** Colours and corner radius; the accent defaults to the site's primary colour. */
  theme?: Partial<CalmLensTheme>;
  /** A comment was posted, whatever its status. */
  onCommentPosted?: (comment: WidgetComment) => void;
  /** The signed-in commenter changed: their profile, or `null` once signed out. */
  onSessionChange?: (commenter: Commenter | null) => void;
  /** The thread's comment count changed. */
  onCountChange?: (count: number) => void;
  /** The API's base URL, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /** The CDN's base URL the human check page comes from, `https://cdn.calmlens.com/v1` by default. */
  cdnBaseUrl?: string;
  /** The `fetch` to call, such as a test's. */
  fetch?: CommentsFetch;
  style?: StyleProp<ViewStyle>;
}

const THREAD_URL_MAX_LENGTH = 2048;
const THREAD_TITLE_MAX_LENGTH = 300;
/** How long the human check may run in the background before it counts as failed. */
const HUMAN_CHECK_TIMEOUT_MS = 30_000;

const isVisible = (comment: WidgetComment) =>
  comment.status === "published" || comment.status === "limited";

const codeOf = (error: unknown) => (error instanceof CommentsApiError ? error.code : undefined);

/** The thread as the API accepts it: an http(s) URL and a title within their limits. */
const threadDetails = (props: Pick<CalmLensCommentsProps, "thread" | "url" | "title">) => {
  const thread: { key: string; url?: string; title?: string } = { key: props.thread };
  if (props.url && /^https?:\/\//.test(props.url) && props.url.length <= THREAD_URL_MAX_LENGTH)
    thread.url = props.url;
  const title = props.title?.trim().slice(0, THREAD_TITLE_MAX_LENGTH).trim();
  if (title) thread.title = title;
  return thread;
};

/** Applies `change` to the comment with `id`, wherever it sits in the tree. */
const updateIn = (
  comments: WidgetComment[],
  id: string,
  change: (comment: WidgetComment) => WidgetComment,
): WidgetComment[] =>
  comments.map((comment) =>
    comment.id === id
      ? change(comment)
      : comment.replies
        ? { ...comment, replies: updateIn(comment.replies, id, change) }
        : comment,
  );

/**
 * The human check page's address for an app's WebView: the page sends its messages to the app
 * through the WebView's bridge (`channel=native`) rather than to a page origin.
 */
export const humanCheckPageUrl = (options: {
  cdnBaseUrl?: string;
  action: HumanCheckRequiredDetails["action"];
  mode: HumanCheckRequiredDetails["mode"];
  theme?: "light" | "dark";
}) => {
  const base = (options.cdnBaseUrl ?? DEFAULT_COMMENTS_CDN_BASE_URL).replace(/\/+$/, "");
  const query = [
    ["channel", "native"],
    ["action", options.action],
    ["appearance", humanCheckAppearance(options.mode)],
    ["theme", options.theme ?? "light"],
  ]
    .map(([name, value]) => `${name}=${encodeURIComponent(value!)}`)
    .join("&");
  return `${base}/embed/human-check?${query}`;
};

type HumanCheckMessage = { calmlensHumanCheck: 1; type: string; token?: string };

const readHumanCheckMessage = (data: string): HumanCheckMessage | undefined => {
  try {
    const message = JSON.parse(data) as HumanCheckMessage;
    return message?.calmlensHumanCheck === 1 && typeof message.type === "string"
      ? message
      : undefined;
  } catch {
    return undefined;
  }
};

interface RunningCheck {
  url: string;
  visible: boolean;
  resolve: (token: string) => void;
  reject: (error: Error) => void;
}

const createStyles = (theme: CalmLensTheme) =>
  StyleSheet.create({
    root: { gap: 16 },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    heading: { fontSize: 18, fontWeight: "600", color: theme.text },
    sorts: { flexDirection: "row", gap: 6 },
    note: { fontSize: 14, color: theme.muted },
    error: { fontSize: 14, color: theme.danger },
    account: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    composer: { gap: 8 },
    box: {
      gap: 8,
      padding: 10,
      borderWidth: 1,
      borderRadius: theme.radius,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    actions: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      justifyContent: "flex-end",
      alignItems: "center",
    },
    input: {
      minHeight: 72,
      padding: 10,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: theme.radius,
      color: theme.text,
      backgroundColor: theme.background,
      textAlignVertical: "top",
    },
    row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    list: { gap: 14 },
    replies: { gap: 12, paddingStart: 14 },
    comment: { gap: 6 },
    divider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
      paddingTop: 12,
    },
    author: { flexDirection: "row", alignItems: "center", gap: 8 },
    avatar: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
      overflow: "hidden",
    },
    avatarInitial: { fontSize: 13, fontWeight: "600", color: theme.text },
    name: { fontWeight: "600", color: theme.text },
    meta: { fontSize: 12, color: theme.muted },
    branding: { fontSize: 12, color: theme.muted, alignSelf: "flex-end" },
    body: { fontSize: 15, lineHeight: 21, color: theme.text },
    attachments: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    attachment: {
      width: 96,
      height: 96,
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
    },
    attachmentImage: { width: "100%", height: "100%" },
    attachmentPlay: {
      position: "absolute",
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: "rgba(0, 0, 0, 0.6)",
      alignItems: "center",
      justifyContent: "center",
    },
    attachmentPlayIcon: { color: "#ffffff", fontSize: 14 },
    placeholder: { fontSize: 14, fontStyle: "italic", color: theme.muted },
    button: {
      paddingVertical: 7,
      paddingHorizontal: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.accent,
      backgroundColor: theme.accent,
    },
    buttonText: { fontSize: 14, fontWeight: "500", color: theme.accentText },
    plainButton: {
      paddingVertical: 4,
      paddingHorizontal: 6,
      borderColor: "transparent",
      backgroundColor: "transparent",
    },
    plainButtonText: { color: theme.text },
    selectedButton: { borderColor: theme.accent },
    // Disabled controls are dashed and muted rather than faded, so their text stays readable.
    disabledButton: {
      backgroundColor: "transparent",
      borderStyle: "dashed",
      borderColor: theme.border,
    },
    disabledButtonText: { color: theme.muted },
    humanCheck: { height: 0, overflow: "hidden" },
    humanCheckShown: { height: 72 },
    // While the thread loads: its layout in plain shapes of the theme's border colour.
    skeleton: { gap: 16 },
    bone: { height: 12, borderRadius: 6, backgroundColor: theme.border },
    skeletonHeading: { width: 120, height: 18, marginVertical: 2 },
    skeletonText: { width: 160, maxWidth: "50%" },
    skeletonName: { width: 96 },
    skeletonLine: { width: "100%", marginVertical: 4 },
    skeletonLastLine: { width: "60%", marginVertical: 4 },
    skeletonButton: { width: 72, height: 34, borderRadius: 8 },
    skeletonInput: { minHeight: 72, borderRadius: theme.radius, backgroundColor: theme.surface },
    skeletonComment: {
      gap: 6,
      padding: 10,
      borderRadius: theme.radius,
      backgroundColor: theme.surface,
    },
  });

type Styles = ReturnType<typeof createStyles>;

/** A comment as it loads: avatar, name and lines of text, hidden from assistive tech. */
const SkeletonComment = ({ lines, styles }: { lines: number; styles: Styles }) => (
  <View aria-hidden style={styles.skeletonComment}>
    <View style={styles.author}>
      <View style={[styles.avatar, styles.bone, { borderRadius: 14 }]} />
      <View style={[styles.bone, styles.skeletonName]} />
    </View>
    {Array.from({ length: lines }, (_, index) => (
      <View
        key={index}
        style={[styles.bone, index === lines - 1 ? styles.skeletonLastLine : styles.skeletonLine]}
      />
    ))}
  </View>
);

const Button = ({
  label,
  onPress,
  disabled,
  plain,
  pressed,
  styles,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  plain?: boolean;
  /** A toggle's state, such as a liked comment's Like. */
  pressed?: boolean;
  styles: Styles;
}) => (
  <Pressable
    role="button"
    aria-label={label}
    aria-pressed={pressed}
    aria-disabled={disabled}
    disabled={disabled}
    onPress={onPress}
    style={[
      styles.button,
      plain && styles.plainButton,
      pressed && styles.selectedButton,
      disabled && styles.disabledButton,
    ]}
  >
    <Text
      style={[
        styles.buttonText,
        plain && styles.plainButtonText,
        disabled && styles.disabledButtonText,
      ]}
    >
      {label}
    </Text>
  </Pressable>
);

const Avatar = ({ author, styles }: { author: WidgetComment["author"]; styles: Styles }) => (
  <View style={styles.avatar}>
    {author.avatarUrl ? (
      <Image
        source={{ uri: author.avatarUrl }}
        accessibilityIgnoresInvertColors
        style={{ width: 28, height: 28 }}
      />
    ) : (
      <Text style={styles.avatarInitial}>{author.name.slice(0, 1).toUpperCase()}</Text>
    )}
  </View>
);

/** A comment thread, for a site whose `nativeApps` setting is on. */
export function CalmLensComments(props: CalmLensCommentsProps): ReactNode {
  const { site, thread, baseUrl, fetch } = props;
  const api = useMemo(
    () => new CommentsApi({ siteId: site, baseUrl, fetch }),
    [site, baseUrl, fetch],
  );
  // The latest props, for callbacks that outlive a render.
  const propsRef = useRef(props);
  propsRef.current = props;
  const messages = useMemo(() => resolveCommentsMessages(props.messages), [props.messages]);

  const [state, setState] = useState<"loading" | "loaded" | "error" | "disabled">("loading");
  const [info, setInfo] = useState<WidgetCommentPage["thread"]>();
  const [comments, setComments] = useState<WidgetComment[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [replyCursors, setReplyCursors] = useState<Record<string, string | null>>({});
  const [sort, setSort] = useState<CommentSort | undefined>(props.sort);
  const [commenter, setCommenter] = useState<Commenter | null>(null);
  // The signed-in reader's suspension or ban: the comment box gives way to a notice.
  const [restriction, setRestriction] = useState<WidgetCommentPage["restriction"]>(null);
  const commenterId = useRef<string | undefined>(undefined);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<{ kind: "reply" | "edit" | "report"; id: string }>();
  const [check, setCheck] = useState<RunningCheck>();
  const passing = useRef<Promise<void> | undefined>(undefined);

  const theme = useNativeTheme(info?.settings.theme, props.theme);
  const [files, setFiles] = useState<Record<string, readonly UploadFile[]>>({});
  useEffect(() => {
    setFiles({});
    setDrafts({});
  }, [site, thread]);
  const styles = useMemo(() => createStyles(theme), [theme]);

  const setFlag = <T,>(
    set: (update: (current: Record<string, T>) => Record<string, T>) => void,
    key: string,
    value: T | undefined,
  ) =>
    set((current) => {
      const next = { ...current };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
  const setError = (key: string, error: unknown) =>
    setFlag(
      setErrors,
      key,
      error === undefined ? undefined : commentsErrorMessage(messages, codeOf(error)),
    );

  const changeSession = useCallback(
    (next: Commenter | null, session?: string) => {
      api.session = session;
      // A pass belongs to the commenter it was issued to.
      api.humanPass = undefined;
      // Another reader's restriction is unknown until the thread loads again.
      if (next?.id !== commenterId.current) {
        setRestriction(null);
        setFiles({});
        setDrafts({});
      }
      commenterId.current = next?.id;
      setCommenter(next);
      propsRef.current.onSessionChange?.(next);
    },
    [api],
  );

  const changeCount = (delta: number) =>
    setInfo((current) => {
      if (!current || delta === 0) return current;
      const commentCount = Math.max(0, current.commentCount + delta);
      propsRef.current.onCountChange?.(commentCount);
      return { ...current, commentCount };
    });

  const load = useCallback(
    async (order: CommentSort | undefined) => {
      try {
        const page = await api.listComments({ thread, ...(order ? { sort: order } : {}) });
        setInfo(page.thread);
        setComments(page.comments);
        setNextCursor(page.nextCursor);
        setRestriction(page.restriction);
        setReplyCursors({});
        setState("loaded");
      } catch (error) {
        setState(codeOf(error) === "comments/disabled" ? "disabled" : "error");
      }
    },
    [api, thread],
  );

  /**
   * Signs in with a token from `getToken`; false when the app's user isn't signed in. `silent`
   * when the reader didn't ask to: a reader whose profile was deleted then stays signed out.
   */
  const signInWithToken = useCallback(
    async (silent = false) => {
      const token = await propsRef.current.getToken?.();
      if (!token) return false;
      try {
        const session = await api.signInWithToken(token, { silent });
        changeSession(session.commenter, session.session);
        setFlag(setErrors, "sign-in", undefined);
      } catch (error) {
        if (codeOf(error) !== "commenter/erased")
          setFlag(setErrors, "sign-in", commentsErrorMessage(messages, codeOf(error)));
      }
      return true;
    },
    [api, changeSession, messages],
  );

  // Opening a thread signs the app's user in, then loads it as them.
  useEffect(() => {
    let active = true;
    setState("loading");
    changeSession(null);
    void (async () => {
      if (propsRef.current.getToken) await signInWithToken(true).catch(() => false);
      if (active) await load(sort);
    })();
    return () => {
      active = false;
    };
  }, [api, thread]); // eslint-disable-line react-hooks/exhaustive-deps

  const requestSignIn = async () => {
    if (!(await signInWithToken())) propsRef.current.onSignInRequest?.();
  };

  const signOut = () => {
    // Ends the session on the server too, so its token can't be used again.
    const ended = api.session;
    if (ended) api.endSession(ended).catch(() => {});
    changeSession(null);
    void load(sort);
  };

  /** Runs the human check the API asked for in the app's WebView, then exchanges its token. */
  const passHumanCheck = (required: HumanCheckRequiredDetails) => {
    passing.current ??= (async () => {
      if (!propsRef.current.WebView)
        throw new CommentsApiError("turnstile/failed", "No WebView to show the human check in");
      const token = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new CommentsApiError("turnstile/failed", "The human check timed out")),
          HUMAN_CHECK_TIMEOUT_MS,
        );
        setCheck({
          url: humanCheckPageUrl({
            cdnBaseUrl: propsRef.current.cdnBaseUrl,
            action: required.action,
            mode: required.mode,
            theme: info?.settings.theme.colorScheme === "dark" ? "dark" : "light",
          }),
          visible: required.mode === "always",
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
      });
      await api.createHumanPass(token);
    })().finally(() => {
      setCheck(undefined);
      passing.current = undefined;
    });
    return passing.current;
  };

  const onHumanCheckMessage = (data: string) => {
    const message = readHumanCheckMessage(data);
    if (!message || !check) return;
    if (message.type === "token" && message.token) check.resolve(message.token);
    else if (message.type === "not-required") check.resolve("");
    else if (message.type === "interactive") setCheck({ ...check, visible: true });
    else if (message.type === "error" || message.type === "expired")
      check.reject(
        new CommentsApiError("turnstile/failed", `The human check said ${message.type}`),
      );
  };

  const handleSessionError = (error: unknown) => {
    const code = codeOf(error);
    if (code === "commenter/session-invalid" || code === "commenter/session-required")
      changeSession(null);
  };

  const run = async (key: string, action: () => Promise<void>) => {
    if (busy[key]) return;
    setFlag(setBusy, key, true);
    setError(key, undefined);
    try {
      await action();
    } catch (error) {
      handleSessionError(error);
      setError(key, error);
    }
    setFlag(setBusy, key, undefined);
  };

  const post = (parent?: WidgetComment) => {
    const key = parent ? `reply:${parent.id}` : "new";
    const body = (drafts[key] ?? "").trim();
    if (!body) return;
    return run(key, async () => {
      const selected = files[key];
      let bundleId: string | undefined;
      if (selected?.length) {
        const reader = api.session;
        const started = await api.startAttachments();
        const { createAttachmentQueue } = await import("./ui/comments/Uploads");
        const queue = createAttachmentQueue<UploadFile>(props, started);
        try {
          queue.addFiles(selected);
          await new Promise<void>((resolve, reject) => {
            const stop = queue.subscribe(({ items }) => {
              if (items.some((item) => item.stage !== "complete" && item.stage !== "failed"))
                return;
              queueMicrotask(() => stop());
              const failed = items.find((item) => item.stage === "failed");
              if (failed || items.length !== selected.length)
                reject(
                  new CommentsApiError(
                    failed?.errorCode ?? "upload/failed",
                    "Attachment upload failed",
                  ),
                );
              else resolve();
            });
          });
          if (
            api.session !== reader ||
            propsRef.current.thread !== thread ||
            propsRef.current.site !== site
          )
            return;
          bundleId = started.bundleId;
        } finally {
          queue.clear();
        }
      }
      const send = () =>
        api.postComment({
          thread: threadDetails(propsRef.current),
          ...(bundleId ? { bundleId } : {}),
          ...(parent ? { parentId: parent.id } : {}),
          body,
        });
      let comment: WidgetComment;
      try {
        comment = await send();
      } catch (error) {
        if (error instanceof CommentsApiError && error.code === "commenter/restricted") {
          // Suspended or banned since the thread loaded.
          setRestriction(error.details as WidgetCommentPage["restriction"]);
        }
        // The site checks visitors: pass the check once, then the pass covers the next comments.
        const required = humanCheckRequired(error);
        if (!required) throw error;
        await passHumanCheck(required);
        comment = await send();
      }
      propsRef.current.onCommentPosted?.(comment);
      if (comment.status === "removed") {
        // Refused: the text stays in the box so the reader can change it.
        setFlag(setErrors, key, messages.refused);
        return;
      }
      setFlag(setFiles, key, undefined);
      setFlag(setDrafts, key, undefined);
      if (comment.status === "pending") setFlag(setNotes, comment.id, messages.pendingNote);
      if (comment.status === "limited") setFlag(setNotes, comment.id, messages.limitedNote);
      if (liveIds.current.delete(comment.id)) {
        if (parent) setOpen(undefined);
        setComments((current) =>
          updateIn(current, comment.id, (found) => ({ ...comment, replies: found.replies })),
        );
        return;
      }
      if (parent) {
        setOpen(undefined);
        setComments((current) =>
          updateIn(current, parent.id, (found) => ({
            ...found,
            replies: [...(found.replies ?? []), comment],
            replyCount: found.replyCount + (isVisible(comment) ? 1 : 0),
          })),
        );
      } else {
        setComments((current) =>
          activeSort === "oldest" ? [...current, comment] : [comment, ...current],
        );
      }
      if (isVisible(comment)) changeCount(1);
    });
  };

  const saveEdit = (comment: WidgetComment) => {
    const key = `edit:${comment.id}`;
    const body = (drafts[key] ?? "").trim();
    if (!body) return;
    return run(key, async () => {
      const updated = await api.editComment(comment.id, body);
      setComments((current) =>
        updateIn(current, comment.id, (found) => ({ ...updated, replies: found.replies })),
      );
      setFlag(setDrafts, key, undefined);
      setOpen(undefined);
    });
  };

  const remove = (comment: WidgetComment) =>
    run(`comment:${comment.id}`, async () => {
      await api.deleteComment(comment.id);
      setComments((current) =>
        updateIn(current, comment.id, (found) => ({
          ...found,
          status: "deleted",
          body: "",
          attachments: [],
        })),
      );
      if (isVisible(comment)) changeCount(-1);
    });

  const toggleLike = (comment: WidgetComment) =>
    run(`comment:${comment.id}`, async () => {
      const result = await api.setLike(comment.id, !comment.liked);
      setComments((current) => updateIn(current, comment.id, (found) => ({ ...found, ...result })));
    });

  const report = (comment: WidgetComment) => {
    const key = `report:${comment.id}`;
    return run(key, async () => {
      await api.reportComment(comment.id, (drafts[key] ?? "").trim() || undefined);
      setFlag(setDrafts, key, undefined);
      setOpen(undefined);
      setFlag(setNotes, comment.id, messages.reported);
    });
  };

  const loadMore = () =>
    run("more", async () => {
      const page = await api.listComments({
        thread,
        cursor: nextCursor,
        ...(sort ? { sort } : {}),
      });

      setComments((current) => {
        const known = new Set(current.map((comment) => comment.id));
        return [...current, ...page.comments.filter((comment) => !known.has(comment.id))];
      });
      setNextCursor(page.nextCursor);
    });

  const loadReplies = (comment: WidgetComment) =>
    run(`replies:${comment.id}`, async () => {
      const page = await api.listComments({
        thread,
        sort: "oldest",
        parentId: comment.id,
        cursor: replyCursors[comment.id] ?? undefined,
      });
      setComments((current) =>
        updateIn(current, comment.id, (found) => {
          const known = new Set((found.replies ?? []).map((reply) => reply.id));
          return {
            ...found,
            replies: [...(found.replies ?? []), ...page.comments.filter((r) => !known.has(r.id))],
          };
        }),
      );
      setReplyCursors((current) => ({ ...current, [comment.id]: page.nextCursor }));
    });

  // A new order keeps the comments shown until it arrives, rather than emptying the thread.
  const changeSort = (next: CommentSort) => {
    setSort(next);
    setFlag(setBusy, "sort", true);
    void load(next).finally(() => setFlag(setBusy, "sort", undefined));
  };

  const signedIn = commenter !== null;
  // A suspended or banned reader can't post or reply.
  const threadOpen = info?.status === "open" && !(signedIn && restriction);
  const activeSort = sort ?? info?.settings.sort ?? "newest";
  const liveIds = useRef(new Set<string>());
  const pagination = useRef({ activeSort, nextCursor });
  pagination.current = { activeSort, nextCursor };
  useEffect(() => {
    liveIds.current.clear();
    const Socket = props.WebSocket ?? globalThis.WebSocket;
    if (state !== "loaded" || props.live === false || !Socket) return;
    return subscribeToComments(api.liveUrl(thread), Socket, (message) => {
      if (message.type === "count") {
        setInfo((previous) =>
          previous ? { ...previous, commentCount: message.commentCount } : previous,
        );
        propsRef.current.onCountChange?.(message.commentCount);
      } else if (message.type === "thread") {
        setInfo((previous) => (previous ? { ...previous, status: message.status } : previous));
      } else if (message.type === "removed") {
        setComments((current) =>
          updateIn(current, message.commentId, (found) => ({
            ...found,
            status: "removed",
            body: null,
            attachments: [],
          })),
        );
      } else if (message.type === "comment") {
        const arrived = message.comment;
        const own = arrived.author.id === commenterId.current;
        const { activeSort, nextCursor } = pagination.current;
        if (
          own &&
          isVisible(arrived) &&
          !(activeSort === "oldest" && nextCursor && !arrived.parentId)
        )
          liveIds.current.add(arrived.id);
        setComments((current) => {
          let exists = false;
          const updated = updateIn(current, arrived.id, (found) => {
            exists = true;
            return { ...arrived, own: found.own, liked: found.liked, replies: found.replies };
          });
          if (exists || !isVisible(arrived)) return updated;
          const comment = { ...arrived, own };
          if (arrived.parentId)
            return updateIn(current, arrived.parentId, (parent) => ({
              ...parent,
              replies: [...(parent.replies ?? []), comment],
              replyCount: parent.replyCount + 1,
            }));
          return activeSort === "oldest"
            ? nextCursor
              ? current
              : [...current, comment]
            : [comment, ...current];
        });
      }
    });
  }, [api, thread, state, props.live, props.WebSocket]);

  const draftInput = (key: string, label: string, placeholder: string) => (
    <TextInput
      aria-label={label}
      placeholder={placeholder}
      placeholderTextColor={theme.muted}
      multiline
      maxLength={COMMENT_BODY_MAX_LENGTH}
      value={drafts[key] ?? ""}
      onChangeText={(text) => setFlag(setDrafts, key, text)}
      editable={!busy[key]}
      scrollEnabled={false}
      style={[
        styles.input,
        (key === "new" || key.startsWith("reply:")) && {
          borderWidth: 0,
          padding: 0,
          backgroundColor: "transparent",
        },
      ]}
    />
  );

  const errorOf = (key: string) =>
    errors[key] ? (
      <Text role="alert" style={styles.error}>
        {errors[key]}
      </Text>
    ) : null;

  const composer = (parent?: WidgetComment) => {
    const key = parent ? `reply:${parent.id}` : "new";
    const selected = files[key] ?? [];
    const pick = props.pick;
    return (
      <View style={styles.box}>
        {draftInput(
          key,
          parent
            ? formatCommentsMessage(messages.replyTo, { name: parent.author.name })
            : messages.composerLabel,
          parent ? messages.replyPlaceholder : messages.composerPlaceholder,
        )}
        {selected.map((file, index) => (
          <Button
            key={index}
            label={formatCommentsMessage(messages.attachmentRemove, { name: file.name })}
            plain
            disabled={busy[key]}
            styles={styles}
            onPress={() =>
              setFlag(
                setFiles,
                key,
                selected.filter((_, i) => i !== index),
              )
            }
          />
        ))}
        <View style={styles.actions}>
          {pick && info?.settings.attachmentUploaderId && (
            <Button
              plain
              styles={styles}
              label={messages.attach}
              disabled={busy[key] || selected.length >= COMMENT_ATTACHMENTS_MAX}
              onPress={() =>
                void run(key, async () => {
                  const picked = await pick({ multiple: true, accept: "image/*,video/*" });
                  if (!picked?.length) return;
                  if (picked.length + selected.length > COMMENT_ATTACHMENTS_MAX)
                    throw new CommentsApiError("comment-attachments/too-many", "Too many files");
                  setFlag(setFiles, key, [...selected, ...picked]);
                })
              }
            />
          )}
          {parent && (
            <Button
              label={messages.cancel}
              plain
              onPress={() => setOpen(undefined)}
              disabled={busy[key]}
              styles={styles}
            />
          )}
          <Button
            label={busy[key] ? messages.posting : messages.post}
            onPress={() => void post(parent)}
            disabled={busy[key] || !drafts[key]?.trim()}
            styles={styles}
          />
        </View>
        {errorOf(key)}
      </View>
    );
  };

  const renderComment = (comment: WidgetComment, index: number): ReactNode => {
    const replies = comment.replies ?? [];
    const shown = replies.filter(isVisible).length;
    const cursor = replyCursors[comment.id];
    const remaining = comment.replyCount - shown;
    const editing = open?.kind === "edit" && open.id === comment.id;
    const placeholder =
      comment.status === "removed"
        ? messages.removedPlaceholder
        : comment.status === "deleted"
          ? messages.deletedPlaceholder
          : undefined;
    const time = new Date(comment.createdAt).toLocaleDateString();
    return (
      <View key={comment.id} style={[styles.comment, index > 0 && styles.divider]}>
        <View role="article" aria-label={comment.author.name} style={styles.comment}>
          {placeholder ? (
            <Text style={styles.placeholder}>{placeholder}</Text>
          ) : (
            <>
              <View style={styles.author}>
                <Avatar author={comment.author} styles={styles} />
                <Text style={styles.name}>{comment.author.name}</Text>
                <Text style={styles.meta}>
                  {[
                    time,
                    comment.editedAt ? messages.edited : null,
                    comment.featured ? messages.featured : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              {editing ? (
                <View style={styles.composer}>
                  {draftInput(`edit:${comment.id}`, messages.edit, "")}
                  <View style={styles.row}>
                    <Button
                      label={messages.save}
                      onPress={() => void saveEdit(comment)}
                      disabled={busy[`edit:${comment.id}`]}
                      styles={styles}
                    />
                    <Button
                      label={messages.cancel}
                      plain
                      onPress={() => setOpen(undefined)}
                      styles={styles}
                    />
                  </View>
                  {errorOf(`edit:${comment.id}`)}
                </View>
              ) : (
                <>
                  <Text style={styles.body}>{comment.body}</Text>
                  {comment.attachments?.length ? (
                    <View style={styles.attachments}>
                      {comment.attachments.map((attachment) => (
                        <Pressable
                          key={attachment.assetId}
                          role="button"
                          testID={`comment.${comment.id}.attachment.${attachment.assetId}`}
                          accessibilityLabel={
                            attachment.type === "video"
                              ? messages.attachmentVideo
                              : messages.attachmentImage
                          }
                          onPress={() => void Linking.openURL(attachment.url)}
                          style={styles.attachment}
                        >
                          <Image
                            source={{ uri: attachment.previewUrl }}
                            accessibilityIgnoresInvertColors
                            style={styles.attachmentImage}
                          />
                          {attachment.type === "video" ? (
                            <View aria-hidden style={styles.attachmentPlay}>
                              {props.icons?.play ?? (
                                <Text style={styles.attachmentPlayIcon}>▶</Text>
                              )}
                            </View>
                          ) : null}
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </>
              )}
              {notes[comment.id] ? <Text style={styles.note}>{notes[comment.id]}</Text> : null}
              <View style={styles.row}>
                {info?.settings.reactions ? (
                  <Button
                    label={`${messages.like} ${formatCommentsMessage(messages.likes, { count: comment.likes })}`}
                    plain
                    pressed={comment.liked}
                    disabled={comment.own || !signedIn}
                    onPress={() => void toggleLike(comment)}
                    styles={styles}
                  />
                ) : null}
                {threadOpen && comment.depth < COMMENT_MAX_DEPTH && isVisible(comment) ? (
                  <Button
                    label={messages.reply}
                    plain
                    onPress={() =>
                      signedIn ? setOpen({ kind: "reply", id: comment.id }) : void requestSignIn()
                    }
                    styles={styles}
                  />
                ) : null}
                {comment.own ? (
                  <>
                    <Button
                      label={messages.edit}
                      plain
                      onPress={() => {
                        setFlag(setDrafts, `edit:${comment.id}`, comment.body ?? "");
                        setOpen({ kind: "edit", id: comment.id });
                      }}
                      styles={styles}
                    />
                    <Button
                      label={messages.delete}
                      plain
                      onPress={() => void remove(comment)}
                      styles={styles}
                    />
                  </>
                ) : signedIn ? (
                  <Button
                    label={messages.report}
                    plain
                    onPress={() => setOpen({ kind: "report", id: comment.id })}
                    styles={styles}
                  />
                ) : null}
              </View>
              {errorOf(`comment:${comment.id}`)}
            </>
          )}
          {open?.kind === "report" && open.id === comment.id ? (
            <View style={styles.composer}>
              {draftInput(`report:${comment.id}`, messages.reportReason, messages.reportReason)}
              <View style={styles.row}>
                <Button
                  label={messages.reportSend}
                  onPress={() => void report(comment)}
                  disabled={busy[`report:${comment.id}`]}
                  styles={styles}
                />
                <Button
                  label={messages.cancel}
                  plain
                  onPress={() => setOpen(undefined)}
                  styles={styles}
                />
              </View>
              {errorOf(`report:${comment.id}`)}
            </View>
          ) : null}
          {open?.kind === "reply" && open.id === comment.id && signedIn ? composer(comment) : null}
        </View>
        {replies.length ? <View style={styles.replies}>{replies.map(renderComment)}</View> : null}
        {(cursor === undefined && remaining > 0) || cursor ? (
          <View style={styles.composer}>
            {busy[`replies:${comment.id}`] ? <SkeletonComment lines={1} styles={styles} /> : null}
            <Button
              label={
                remaining > 1
                  ? formatCommentsMessage(messages.moreReplies, { count: remaining })
                  : messages.moreRepliesOne
              }
              plain
              disabled={busy[`replies:${comment.id}`]}
              onPress={() => void loadReplies(comment)}
              styles={styles}
            />
            {errorOf(`replies:${comment.id}`)}
          </View>
        ) : null}
      </View>
    );
  };

  const count = info?.commentCount ?? 0;
  const title =
    count === 1
      ? messages.commentCountOne
      : formatCommentsMessage(messages.commentCount, { count });
  const WebView = props.WebView;

  return (
    <View role="region" aria-label={title} style={[styles.root, props.style]}>
      {state === "loading" ? (
        // The loaded thread's layout, so nothing moves when it arrives.
        <View role="status" aria-label={messages.loading} aria-busy style={styles.skeleton}>
          <View aria-hidden style={[styles.bone, styles.skeletonHeading]} />
          {signedIn || props.getToken ? (
            <View aria-hidden style={styles.composer}>
              <View style={styles.skeletonInput} />
              <View style={[styles.bone, styles.skeletonButton]} />
            </View>
          ) : (
            <View aria-hidden style={styles.row}>
              <View style={[styles.bone, styles.skeletonText]} />
              <View style={[styles.bone, styles.skeletonButton]} />
            </View>
          )}
          <SkeletonComment lines={1} styles={styles} />
        </View>
      ) : null}
      {state === "disabled" ? <Text style={styles.note}>{messages.disabled}</Text> : null}
      {state === "error" ? (
        <View style={styles.row}>
          <Text style={styles.error}>{messages.loadFailed}</Text>
          <Button
            label={messages.retry}
            onPress={() => {
              setState("loading");
              void load(sort);
            }}
            styles={styles}
          />
        </View>
      ) : null}
      {state === "loaded" && info ? (
        <>
          <View style={styles.header}>
            <Text role="heading" style={styles.heading}>
              {title}
            </Text>
            <View role="group" aria-label={messages.sort} style={styles.sorts}>
              {(["newest", "oldest", "top"] as const).map((option) => (
                <Button
                  key={option}
                  label={
                    option === "newest"
                      ? messages.sortNewest
                      : option === "oldest"
                        ? messages.sortOldest
                        : messages.sortTop
                  }
                  plain
                  pressed={activeSort === option}
                  onPress={() => changeSort(option)}
                  styles={styles}
                />
              ))}
            </View>
          </View>
          {signedIn ? (
            <View style={styles.account}>
              <Text style={styles.note}>
                {formatCommentsMessage(messages.signedInAs, { name: commenter.name })}
              </Text>
              <Button label={messages.signOut} plain onPress={signOut} styles={styles} />
            </View>
          ) : null}
          {info?.status === "open" && signedIn && restriction ? (
            <Text style={styles.note}>{messages["commenter/restricted"]}</Text>
          ) : !threadOpen ? (
            <Text style={styles.note}>{messages.closed}</Text>
          ) : signedIn ? (
            composer()
          ) : (
            <View style={styles.row}>
              <Text style={styles.note}>{messages.signInPrompt}</Text>
              {info.settings.signIn.sso ? (
                <Button
                  label={messages.signIn}
                  onPress={() => void requestSignIn()}
                  styles={styles}
                />
              ) : null}
            </View>
          )}
          {errorOf("sign-in")}
          {check && WebView ? (
            <View style={[styles.humanCheck, check.visible && styles.humanCheckShown]}>
              <WebView
                source={{ uri: check.url }}
                javaScriptEnabled
                domStorageEnabled
                accessibilityLabel={messages.humanCheck}
                onMessage={(event) => onHumanCheckMessage(event.nativeEvent.data)}
                style={{ flex: 1, backgroundColor: "transparent" }}
              />
            </View>
          ) : null}
          {comments.length === 0 ? <Text style={styles.note}>{messages.empty}</Text> : null}
          <View style={styles.list}>{comments.map(renderComment)}</View>
          {nextCursor ? (
            <View style={styles.composer}>
              {busy.more ? <SkeletonComment lines={2} styles={styles} /> : null}
              <Button
                label={messages.loadMore}
                plain
                disabled={busy.more}
                onPress={() => void loadMore()}
                styles={styles}
              />
              {errorOf("more")}
            </View>
          ) : null}
          {info?.settings.branding ? (
            <Text
              testID="comments.powered-by"
              role="link"
              style={styles.branding}
              onPress={() => void Linking.openURL(COMMENTS_BRANDING_URL)}
            >
              {messages.poweredBy}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
