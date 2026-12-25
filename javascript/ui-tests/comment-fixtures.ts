import type { WidgetAuthorSession, WidgetPost, WidgetPostPage } from "../src/ui";

export const PROJECT = "proj_7Hq2Lm9Xp4Rt6Vb3Nc8K";
export const author = (authorId: string, name: string) => ({ authorId, name, avatarUrl: null });

export const comment = (id: string, overrides: Partial<WidgetPost> = {}): WidgetPost => ({
  id,
  parentId: null,
  depth: 0,
  author: author("athr_other", "Ada"),
  body: `body of ${id}`,
  title: null,
  rating: null,
  verified: false,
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
  overrides: Partial<WidgetPostPage["thread"]> = {},
  settings: Partial<WidgetPostPage["thread"]["settings"]> = {},
): WidgetPostPage["thread"] => ({
  visibility: "public",
  threadId: "thr_1",
  status: "open",
  postCount: 2,
  ratingSummary: { count: 0, average: 0, counts: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } },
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

export const session = (name = "Grace", authorId = "user-1"): WidgetAuthorSession => ({
  session: `clas_${name}`,
  expiresAt: Date.now() + 60_000,
  author: {
    authorId,
    name,
    avatar: null,
    email: null,
    replyEmails: true,
    publishedPosts: 3,
    createdAt: 0,
    lastSeenAt: 0,
  },
});

export const page = (
  posts: WidgetPost[],
  nextCursor: string | null = null,
  threadOverrides: Parameters<typeof thread> = [],
  restriction: WidgetPostPage["restriction"] = null,
): WidgetPostPage => ({
  thread: thread(...threadOverrides),
  posts,
  nextCursor,
  viewerReview: null,
  restriction,
});
