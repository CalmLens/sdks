import type { CommenterSession, WidgetComment, WidgetCommentPage } from "../src/ui";

export const PROJECT = "proj_7Hq2Lm9Xp4Rt6Vb3Nc8K";
export const author = (id: string, name: string) => ({ id, name, avatarUrl: null });

export const comment = (id: string, overrides: Partial<WidgetComment> = {}): WidgetComment => ({
  id,
  parentId: null,
  depth: 0,
  author: author("cmtr_other", "Ada"),
  body: `body of ${id}`,
  attachments: [],
  status: "published",
  featured: false,
  likes: 0,
  liked: false,
  own: false,
  replyCount: 0,
  createdAt: Date.UTC(2026, 11, 1),
  editedAt: null,
  ...overrides,
});

const thread = (
  overrides: Partial<WidgetCommentPage["thread"]> = {},
  settings: Partial<WidgetCommentPage["thread"]["settings"]> = {},
): WidgetCommentPage["thread"] => ({
  threadId: "cthr_1",
  status: "open",
  commentCount: 2,
  settings: {
    signIn: { sso: true, email: true },
    reactions: true,
    sort: "newest",
    theme: {
      colorScheme: "auto",
      light: { primary: null, surface: null },
      dark: { primary: null, surface: null },
      radius: null,
      fontFamily: null,
    },
    font: null,
    avatarUploaderId: null,
    attachmentUploaderId: null,
    humanCheck: "off",
    branding: false,
    ...settings,
  },
  ...overrides,
});

export const session = (
  name = "Grace",
  externalId: string | null = "user-1",
): CommenterSession => ({
  session: `sess_${name}`,
  expiresAt: Date.now() + 60_000,
  commenter: {
    id: "cmtr_me",
    projectId: PROJECT,
    externalId,
    name,
    avatar: null,
    email: null,
    replyEmails: true,
    publishedComments: 3,
    createdAt: 0,
    lastSeenAt: 0,
  },
});

export const page = (
  comments: WidgetComment[],
  nextCursor: string | null = null,
  threadOverrides: Parameters<typeof thread> = [],
  restriction: WidgetCommentPage["restriction"] = null,
): WidgetCommentPage => ({ thread: thread(...threadOverrides), comments, nextCursor, restriction });
