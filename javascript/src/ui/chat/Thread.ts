// Connects the chat widget to a CalmLens private thread: signs the reader in, loads and pages the
// conversation, sends messages with their attachments, and follows live updates. It has no DOM of its
// own, so a React Native app or your own interface can use it too.

import type { WidgetAuthorSession } from "../../contract/Author";
import {
  CommentsApi,
  CommentsApiError,
  type CommentsFetch,
  type DiscussionLiveMessage,
  type WidgetPost,
  type WidgetPostPage,
} from "../comments/Api";
import { subscribeToComments } from "../comments/Live";
import { tokenRequestHeaders } from "../TokenRequest";
import type { UploadControllerOptions, UploadFile } from "../UploadController";
import type { ChatItemStatus } from "./State";
import type { ChatAttachment, ChatItem, ChatRevealed } from "./Widget";

/** Why the reader can't post for now: they are suspended until a time, or banned. */
export type ThreadChatRestriction = NonNullable<WidgetPostPage["restriction"]>;

export interface ThreadChatOptions {
  projectId: string;
  /** The private thread's key, as your server created it. */
  thread: string;
  namespace?: string;
  /**
   * The signed-in reader's ID, the `user.id` of their token. With it, the reader's session is kept
   * in memory and used for each conversation they open, rather than signing in again for each.
   */
  authorId?: string;
  /** Returns an author token your server signed for the reader. */
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  /** An endpoint of yours that answers a `POST` of `{ projectId }` with `{ token }`. */
  tokenUrl?: string;
  /** Follows new messages as they arrive. On by default. */
  live?: boolean;
  baseUrl?: string;
  cdnBaseUrl?: string;
  /** A request, sign-in or upload failed. A message that failed also shows as `failed`. */
  onError?: (error: unknown) => void;
  fetch?: CommentsFetch;
  WebSocket?: typeof WebSocket;
  createUploadClient?: UploadControllerOptions["createClient"];
}

/** A message of the thread, as the chat widget takes it. */
export interface ThreadChatItem extends ChatItem {
  /** The post behind it, once it's sent. */
  post?: WidgetPost;
}

export interface ThreadChatState {
  /** Whether the first messages have loaded. */
  ready: boolean;
  /** The messages loaded so far, oldest first. */
  items: readonly ThreadChatItem[];
  hasOlder: boolean;
  /** Your server closed the thread, or the reader is suspended or banned: they can't write in it. */
  disabled: boolean;
  restriction: ThreadChatRestriction | null;
  /** Why the conversation couldn't load, such as `thread/not-found` for someone who isn't a member. */
  error?: CommentsApiError;
}

/** What a message is sent with. The chat widget's `onSend` passes one. */
export interface ThreadChatMessage<F extends UploadFile = UploadFile> {
  text: string;
  /** Pictures, videos and voice messages, up to four, in a project that takes attachments. */
  files?: readonly F[];
}

export interface ThreadChat {
  /** The same object until something changes. */
  getState: () => ThreadChatState;
  /** Calls `listener` after each change. Returns a function that stops it. */
  subscribe: (listener: () => void) => () => void;
  /** Adds the message as `sending` at once, and sends messages one at a time, in order. */
  send: (message: ThreadChatMessage) => void;
  /** Sends a `failed` message again. */
  retry: (item: ChatItem) => void;
  /**
   * Loads a covered message's content. Rejects with `viewer/age-confirmation-required` when the
   * message is age-restricted (`post.ageRestricted`) and the reader's token doesn't say they are a
   * confirmed adult.
   */
  reveal: (item: ChatItem) => Promise<ChatRevealed>;
  loadOlder: () => Promise<void>;
  /** Reports someone else's message to your reviewers. */
  report: (item: ChatItem, reason?: string) => Promise<void>;
  /** Deletes one of the reader's own messages for everyone. */
  remove: (item: ChatItem) => Promise<void>;
  /** Loads the newest messages again, such as when your app comes back to the front. */
  reload: () => Promise<void>;
  destroy: () => void;
}

const LIVE_SESSION_PROTOCOL = "calmlens-session";
const AGE_CONFIRMATION_REQUIRED = "viewer/age-confirmation-required";
/** Attachment URLs last an hour. Until then a reload keeps them, so pictures don't load again. */
const ATTACHMENT_URL_REUSE_MS = 40 * 60 * 1000;
/** A saved session is replaced a little before it expires. */
const SESSION_MARGIN_MS = 60 * 1000;

const STATUS: Record<WidgetPost["status"], ChatItemStatus | undefined> = {
  published: "sent",
  limited: "sent",
  pending: "held",
  removed: "refused",
  deleted: undefined,
};

/** Each reader's session, by project and author, for as long as the page or app is open. */
const sessions = new Map<string, Promise<WidgetAuthorSession>>();

interface Draft extends ThreadChatItem {
  message: ThreadChatMessage;
  previews: string[];
}

const isBlob = (file: unknown): file is Blob => typeof Blob !== "undefined" && file instanceof Blob;

const toAttachments = (post: WidgetPost): ChatAttachment[] =>
  post.attachments.map(({ type, url }) => ({ type, url }));

const attachmentType = ({ type }: UploadFile): ChatAttachment["type"] =>
  type.startsWith("video/") ? "video" : type.startsWith("audio/") ? "audio" : "image";

const byTime = (a: WidgetPost, b: WidgetPost) =>
  a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

class PrivateThreadChat implements ThreadChat {
  readonly #options: ThreadChatOptions;
  readonly #api: CommentsApi;
  readonly #listeners = new Set<() => void>();
  readonly #posts = new Map<string, WidgetPost>();
  /** When each post's attachment URLs were made. */
  readonly #signedAt = new Map<string, number>();
  readonly #abort = new AbortController();
  #drafts: Draft[] = [];
  /** Own posts that arrived live while a message was being sent, which may be that message. */
  #early: WidgetPost[] = [];
  #cursor: string | null = null;
  #page: WidgetPostPage["thread"] | undefined;
  #restriction: ThreadChatRestriction | null = null;
  #error: CommentsApiError | undefined;
  #state: ThreadChatState;
  #signingIn: Promise<void> | undefined;
  #sending = false;
  #sent = 0;
  #loading: Promise<void> | undefined;
  #loadingOlder: Promise<void> | undefined;
  #stopLive: (() => void) | undefined;
  #destroyed = false;

  constructor(options: ThreadChatOptions) {
    this.#options = options;
    this.#api = new CommentsApi(options);
    this.#state = this.#snapshot();
    void this.reload().catch(() => {});
  }

  getState = (): ThreadChatState => this.#state;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  send = ({ text, files = [] }: ThreadChatMessage): void => {
    const body = text.trim();
    if (!body && files.length === 0) return;
    const previews = files.map((file) =>
      isBlob(file) && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(file)
        : (file.uri ?? ""),
    );
    this.#sent += 1;
    this.#drafts.push({
      id: `draft-${this.#sent}`,
      mine: true,
      status: "sending",
      text: body,
      attachments: files.flatMap((file, index) =>
        previews[index] ? [{ type: attachmentType(file), url: previews[index] }] : [],
      ),
      sentAt: Date.now(),
      message: { text: body, files },
      previews: previews.filter((url) => url.startsWith("blob:")),
    });
    this.#changed();
    void this.#sendNext();
  };

  retry = ({ id }: ChatItem): void => {
    const draft = this.#drafts.find((item) => item.id === id && item.status === "failed");
    if (!draft) return;
    this.#updateDraft(draft, "sending");
    void this.#sendNext();
  };

  reveal = async ({ id }: ChatItem): Promise<ChatRevealed> => {
    const open = () => this.#authorized(() => this.#api.getComment(id));
    const post = await open().catch(async (error: unknown) => {
      if (!(error instanceof CommentsApiError) || error.code !== AGE_CONFIRMATION_REQUIRED)
        throw error;
      // The reader may have confirmed their age since they signed in: a new token says so.
      await this.#renewSession();
      return open();
    });
    return { text: post.body ?? undefined, attachments: toAttachments(post) };
  };

  report = ({ id }: ChatItem, reason?: string): Promise<void> =>
    this.#authorized(() => this.#api.reportComment(id, reason));

  remove = async ({ id }: ChatItem): Promise<void> => {
    const draft = this.#drafts.find((item) => item.id === id);
    if (draft) {
      if (draft.status !== "failed") return;
      this.#dropDraft(draft);
    } else {
      await this.#authorized(() => this.#api.deleteComment(id));
      this.#posts.delete(id);
    }
    this.#changed();
  };

  reload = (): Promise<void> => {
    this.#loading ??= this.#load().finally(() => {
      this.#loading = undefined;
    });
    return this.#loading;
  };

  loadOlder = (): Promise<void> => {
    this.#loadingOlder ??= this.#loadOlder().finally(() => {
      this.#loadingOlder = undefined;
    });
    return this.#loadingOlder;
  };

  destroy = (): void => {
    this.#destroyed = true;
    this.#abort.abort();
    this.#stopLive?.();
    this.#listeners.clear();
    for (const draft of [...this.#drafts]) this.#dropDraft(draft);
  };

  // ------ Signing in

  async #token(): Promise<string> {
    const { getToken, tokenUrl, projectId, fetch: customFetch } = this.#options;
    let token: unknown = await getToken?.();
    if (!getToken && tokenUrl) {
      const send = customFetch ?? ((url, init) => globalThis.fetch(url, init));
      const response = await send(tokenUrl, {
        method: "POST",
        headers: tokenRequestHeaders(tokenUrl),
        body: JSON.stringify({ projectId }),
        credentials: "same-origin",
        signal: this.#abort.signal,
      });
      if (!response.ok)
        throw new CommentsApiError(
          "client-token/refused",
          `Your token endpoint answered ${response.status}`,
          response.status,
        );
      token = ((await response.json().catch(() => ({}))) as { token?: unknown }).token;
    }
    if (typeof token !== "string" || !token)
      throw new CommentsApiError("author/sign-in-required", "The reader isn't signed in");
    return token;
  }

  get #sessionKey(): string | undefined {
    const { projectId, authorId } = this.#options;
    return authorId && JSON.stringify([this.#api.origin, projectId, authorId]);
  }

  async #signIn(): Promise<void> {
    const key = this.#sessionKey;
    const saved = key ? await sessions.get(key)?.catch(() => undefined) : undefined;
    if (
      saved &&
      saved.session !== this.#api.session &&
      saved.expiresAt > Date.now() + SESSION_MARGIN_MS
    ) {
      this.#api.session = saved.session;
      return;
    }
    const started = this.#token().then((token) => this.#api.signInWithToken(token));
    if (key) sessions.set(key, started);
    try {
      const signedIn = await started;
      const { authorId } = this.#options;
      if (authorId !== undefined && signedIn.author.authorId !== authorId)
        throw new CommentsApiError(
          "client-token/invalid",
          "The token is for another user than `authorId`",
        );
      this.#api.session = signedIn.session;
    } catch (error) {
      if (key && sessions.get(key) === started) sessions.delete(key);
      throw error;
    }
  }

  /** Signs in once, for every request waiting for it. */
  #signInOnce(): Promise<void> {
    this.#signingIn ??= this.#signIn().finally(() => {
      this.#signingIn = undefined;
    });
    return this.#signingIn;
  }

  /** Replaces the reader's session with one from a new token. */
  #renewSession(): Promise<void> {
    if (this.#sessionKey) sessions.delete(this.#sessionKey);
    return this.#signInOnce();
  }

  /** Runs a request with the reader's session, signing in first, and again if the session ended. */
  async #authorized<T>(request: () => Promise<T>): Promise<T> {
    if (!this.#api.session) await this.#signInOnce();
    const used = this.#api.session;
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof CommentsApiError) || error.status !== 401) throw error;
      if (this.#api.session === used) await this.#signInOnce();
      return request();
    }
  }

  // ------ Reading

  async #load(): Promise<void> {
    const { thread } = this.#options;
    try {
      const page = await this.#authorized(() =>
        this.#api.listComments({ thread, signal: this.#abort.signal }),
      );
      if (this.#destroyed) return;
      if (page.thread.visibility !== "private")
        throw new CommentsApiError("thread/not-found", "There's no private thread with this key");
      const newest = new Set(page.posts.map(({ id }) => id));
      const overlaps = [...this.#posts.keys()].some((id) => newest.has(id));
      if (!overlaps || !page.nextCursor) {
        // Nothing in common with what's shown, or the page is the whole thread: start from it.
        this.#posts.clear();
        this.#cursor = page.nextCursor;
      } else {
        const oldest = page.posts.at(-1);
        for (const post of [...this.#posts.values()])
          if (oldest && byTime(post, oldest) >= 0 && !newest.has(post.id))
            this.#posts.delete(post.id);
      }
      for (const post of page.posts) this.#keep(post);
      this.#page = page.thread;
      this.#restriction = page.restriction;
      this.#error = undefined;
      this.#changed();
      this.#listen();
    } catch (error) {
      if (this.#destroyed) return;
      this.#error =
        error instanceof CommentsApiError
          ? error
          : new CommentsApiError(
              "sdk/network-error",
              error instanceof Error ? error.message : String(error),
            );
      this.#changed();
      this.#options.onError?.(error);
      throw error;
    }
  }

  async #loadOlder(): Promise<void> {
    const cursor = this.#cursor;
    if (!cursor) return;
    const page = await this.#authorized(() =>
      this.#api.listComments({
        thread: this.#options.thread,
        cursor,
        signal: this.#abort.signal,
      }),
    );
    // A reload replaced the messages this page followed.
    if (this.#destroyed || this.#cursor !== cursor) return;
    for (const post of page.posts) this.#keep(post);
    this.#cursor = page.nextCursor;
    this.#changed();
  }

  #keep(post: WidgetPost): void {
    const known = this.#posts.get(post.id);
    const signedAt = this.#signedAt.get(post.id) ?? 0;
    const samePictures =
      known !== undefined &&
      known.attachments.length > 0 &&
      Date.now() - signedAt < ATTACHMENT_URL_REUSE_MS &&
      known.ageRestricted === post.ageRestricted &&
      known.attachments.length === post.attachments.length &&
      known.attachments.every(({ assetId }, index) => assetId === post.attachments[index]?.assetId);
    if (!samePictures) this.#signedAt.set(post.id, Date.now());
    this.#posts.set(post.id, samePictures ? { ...post, attachments: known.attachments } : post);
  }

  #listen(): void {
    const Socket = this.#options.WebSocket ?? globalThis.WebSocket;
    if (this.#stopLive || this.#options.live === false || !Socket) return;
    this.#stopLive = subscribeToComments(
      this.#api.liveUrl(this.#options.thread),
      Socket,
      (message) => this.#receive(message),
      {
        protocols: () => [LIVE_SESSION_PROTOCOL, this.#api.session ?? ""],
        onReconnect: () => void this.reload().catch(() => {}),
        // The reader may have been removed from the thread, which a reload finds out. It also
        // starts listening again, once the thread can be reached.
        onEnd: () => {
          this.#stopLive = undefined;
          if (!this.#destroyed) void this.reload().catch(() => {});
        },
      },
    );
  }

  #receive(message: DiscussionLiveMessage): void {
    if (message.type === "post") {
      if (this.#sending && message.post.own && !this.#posts.has(message.post.id)) {
        this.#early.push(message.post);
        return;
      }
      this.#keep(message.post);
    } else if (message.type === "removed") this.#posts.delete(message.postId);
    else if (message.type === "thread" && this.#page)
      this.#page = { ...this.#page, status: message.status };
    else return;
    this.#changed();
  }

  // ------ Sending

  async #sendNext(): Promise<void> {
    if (this.#sending || this.#destroyed) return;
    const draft = this.#drafts.find(({ status }) => status === "sending");
    if (!draft) return;
    this.#sending = true;
    try {
      const post = await this.#post(draft.message);
      this.#dropDraft(draft);
      this.#keep(post);
    } catch (error) {
      if (!this.#destroyed) {
        this.#updateDraft(draft, "failed");
        this.#options.onError?.(error);
      }
    }
    this.#sending = false;
    for (const post of this.#early) this.#keep(post);
    this.#early = [];
    if (this.#destroyed) return;
    this.#changed();
    void this.#sendNext();
  }

  async #post({ text, files = [] }: ThreadChatMessage): Promise<WidgetPost> {
    const { signal } = this.#abort;
    const thread = { key: this.#options.thread, visibility: "private" as const };
    const bundleId = files.length > 0 ? await this.#upload(files) : undefined;
    return this.#authorized(() =>
      this.#api.postComment({ thread, body: text, ...(bundleId && { bundleId }) }, { signal }),
    );
  }

  async #upload(files: readonly UploadFile[]): Promise<string> {
    const [started, { createAttachmentQueue }] = await Promise.all([
      this.#authorized(() =>
        this.#api.startAttachments({
          thread: this.#options.thread,
          signal: this.#abort.signal,
        }),
      ),
      import("../comments/Uploads"),
    ]);
    if (files.length > started.tokens.length)
      throw new CommentsApiError(
        "post-attachments/too-many",
        `A message takes up to ${started.tokens.length} attachments`,
      );
    const queue = createAttachmentQueue<UploadFile>(
      this.#options,
      started,
      undefined,
      "image/*,video/*,audio/*",
    );
    const cancel = () => queue.clear();
    this.#abort.signal.addEventListener("abort", cancel, { once: true });
    try {
      await new Promise<void>((resolve, reject) => {
        queue.subscribe(({ items }) => {
          const failed = items.find(({ stage }) => stage === "failed");
          if (failed)
            reject(
              new CommentsApiError(failed.errorCode ?? "sdk/network-error", "An upload failed"),
            );
          else if (this.#destroyed)
            reject(new CommentsApiError("sdk/cancelled", "The request was cancelled"));
          else if (items.length > 0 && items.every(({ stage }) => stage === "complete")) resolve();
        });
        queue.addFiles([...files]);
      });
    } finally {
      this.#abort.signal.removeEventListener("abort", cancel);
      queue.clear();
    }
    return started.bundleId;
  }

  #updateDraft(draft: Draft, status: ChatItemStatus): void {
    this.#drafts = this.#drafts.map((item) => (item.id === draft.id ? { ...item, status } : item));
    this.#changed();
  }

  #dropDraft(draft: Draft): void {
    this.#drafts = this.#drafts.filter(({ id }) => id !== draft.id);
    for (const url of draft.previews) URL.revokeObjectURL(url);
  }

  // ------ State

  #item(post: WidgetPost): ThreadChatItem[] {
    const status = STATUS[post.status];
    if (!status) return [];
    return [
      {
        id: post.id,
        mine: post.own,
        author: {
          name: post.author.name,
          ...(post.author.avatarUrl && { avatarUrl: post.author.avatarUrl }),
        },
        ...(post.body !== null && { text: post.body }),
        attachments: toAttachments(post),
        sentAt: post.createdAt,
        status,
        ...(post.covered && { covered: true }),
        post,
      },
    ];
  }

  #snapshot(): ThreadChatState {
    return {
      ready: this.#page !== undefined,
      items: [
        ...[...this.#posts.values()].sort(byTime).flatMap((post) => this.#item(post)),
        ...this.#drafts.map(({ message: _, previews: __, ...item }) => item),
      ],
      hasOlder: this.#cursor !== null,
      disabled:
        this.#page?.status === "closed" || this.#restriction !== null || this.#error !== undefined,
      restriction: this.#restriction,
      ...(this.#error && { error: this.#error }),
    };
  }

  #changed(): void {
    if (this.#destroyed) return;
    this.#state = this.#snapshot();
    for (const listener of [...this.#listeners]) listener();
  }
}

/**
 * Connects the chat widget to a private thread. Pass its state's `items` and its `send`, `retry`,
 * `reveal` and `loadOlder` to the widget, and call `destroy` when the conversation closes.
 */
export const createThreadChat = (options: ThreadChatOptions): ThreadChat =>
  new PrivateThreadChat(options);
