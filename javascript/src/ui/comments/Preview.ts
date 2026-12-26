// Read-only HTML preview for CalmLens Comments; no browser runtime or API access required.
import type { WidgetPost, WidgetPostPage } from "./Api";
import type { CommentsMessages } from "./Messages";
import { type CommentsWidgetOptions, commentsPreviewHtml } from "./Widget";

interface PublicPost
  extends Partial<Omit<WidgetPost, "id" | "body" | "author" | "status" | "replies">> {
  id: string;
  body: string | null;
  author: { name: string; avatarUrl?: string | null };
  status: string;
  replies?: readonly PublicPost[];
}

/** A public first page, read without an author's session. Pass all of it to show all of it. */
export interface CommentsInitialPage {
  thread: {
    postCount: number;
    status?: string;
    settings?: Partial<WidgetPostPage["thread"]["settings"]>;
  };
  posts: readonly PublicPost[];
  nextCursor?: string | null;
}

/** The options that change how the first page looks. */
export type CommentsPreviewOptions = Pick<
  Partial<CommentsWidgetOptions>,
  | "thread"
  | "sort"
  | "headingLevel"
  | "icons"
  | "token"
  | "getToken"
  | "tokenUrl"
  | "onSignInRequest"
> & {
  /** The page's language, for its dates. */
  lang?: string;
};

/** A thread's first page, or without one, that it's loading. */
export const renderCommentsPreview = (
  page: CommentsInitialPage | undefined,
  messages?: Partial<CommentsMessages>,
  { lang, ...options }: CommentsPreviewOptions = {},
): string => commentsPreviewHtml({ projectId: "", thread: "", ...options, messages }, page, lang);
