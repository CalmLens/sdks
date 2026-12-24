import { n as ClassificationCategory } from "./Classification-CPGgcEWq.js";
import * as zod from "zod";
/**
 * CalmLens Discussions: hosted threads and posts for a project's pages (comments, forums, Q&A).
 * Every post (and each edit) is an ordinary text upload with its author as `authorId` and the posts
 * it replies to as its context, so it is decided by the project's policy like any other upload,
 * held for review the same way, and counts towards the author's strikes. A post's status follows
 * its upload's decision.
 */
declare const POST_BODY_MAX_LENGTH = 5000;
declare const POST_TITLE_MAX_LENGTH = 140;
declare const THREAD_KEY_MAX_LENGTH = 256;
declare const DEFAULT_REVIEWS_NAMESPACE = "reviews";
declare const POST_MAX_DEPTH = 5;
declare const AUTHOR_NAME_MAX_LENGTH = 64;
declare const POST_REPORT_REASON_MAX_LENGTH = 500;
/** Lines one import request may hold. */
declare const DISCUSSION_IMPORT_MAX_LINES = 1000;
/** Pictures and videos one post may carry. */
declare const POST_ATTACHMENTS_MAX = 4;
/** The largest attachment an author may upload, in bytes. */
declare const POST_ATTACHMENT_MAX_BYTES: number;
/** The largest profile picture an author may upload, in bytes. */
declare const AUTHOR_AVATAR_MAX_BYTES: number;
declare const DISCUSSION_SORTS: readonly ["newest", "oldest", "top"];
declare const DISCUSSION_SORT_SCHEMA: zod.ZodEnum<{
  newest: "newest";
  oldest: "oldest";
  top: "top";
}>;
type DiscussionSort = zod.infer<typeof DISCUSSION_SORT_SCHEMA>;
declare const DISCUSSION_THREAD_SORT_SCHEMA: zod.ZodEnum<{
  highest: "highest";
  lowest: "lowest";
  newest: "newest";
  oldest: "oldest";
  top: "top";
}>;
type DiscussionThreadSort = zod.infer<typeof DISCUSSION_THREAD_SORT_SCHEMA>;
type PostRating = 1 | 2 | 3 | 4 | 5;
/** Aggregated star ratings for a thread's visible top-level rated posts. */
declare const RATING_SUMMARY_SCHEMA: zod.ZodObject<{
  count: zod.ZodNumber;
  average: zod.ZodNumber;
  counts: zod.ZodObject<{
    "1": zod.ZodNumber;
    "2": zod.ZodNumber;
    "3": zod.ZodNumber;
    "4": zod.ZodNumber;
    "5": zod.ZodNumber;
  }, zod.core.$strict>;
}, zod.core.$strict>;
type RatingSummary = zod.infer<typeof RATING_SUMMARY_SCHEMA>;
/** Computes a `RatingSummary` from stored per-star bucket counts. */
declare const ratingSummaryFromBuckets: (buckets: {
  rating1Count: number;
  rating2Count: number;
  rating3Count: number;
  rating4Count: number;
  rating5Count: number;
}) => RatingSummary;
declare const DISCUSSION_SETTINGS_SCHEMA: zod.ZodObject<{
  enabled: zod.ZodBoolean;
  signIn: zod.ZodObject<{
    sso: zod.ZodBoolean;
    email: zod.ZodBoolean;
  }, zod.core.$strict>;
  premoderation: zod.ZodEnum<{
    all: "all";
    "new-authors": "new-authors";
    off: "off";
  }>;
  newAuthorPosts: zod.ZodNumber;
  sort: zod.ZodEnum<{
    newest: "newest";
    oldest: "oldest";
    top: "top";
  }>;
  reactions: zod.ZodBoolean;
  replyEmails: zod.ZodBoolean;
  avatarUploads: zod.ZodBoolean;
  attachments: zod.ZodBoolean;
  closeAfterDays: zod.ZodNullable<zod.ZodNumber>;
  branding: zod.ZodBoolean;
}, zod.core.$strict>;
type DiscussionSettings = zod.infer<typeof DISCUSSION_SETTINGS_SCHEMA>;
declare const DEFAULT_DISCUSSION_SETTINGS: DiscussionSettings;
/**
 * A post's status: `published` (shown), `limited` (shown, with reduced reach: below published
 * posts), `pending` (being moderated or waiting for a moderator; shown only to its author),
 * `removed` (by moderation or a moderator) or `deleted` (by its author or an erasure). Removed and
 * deleted posts with replies stay as placeholders so their replies keep their place.
 */
declare const POST_STATUSES: readonly ["published", "limited", "pending", "removed", "deleted"];
declare const POST_STATUS_SCHEMA: zod.ZodEnum<{
  deleted: "deleted";
  limited: "limited";
  pending: "pending";
  published: "published";
  removed: "removed";
}>;
type PostStatus = zod.infer<typeof POST_STATUS_SCHEMA>;
declare const DISCUSSION_THREAD_STATUS_SCHEMA: zod.ZodEnum<{
  closed: "closed";
  open: "open";
}>;
type DiscussionThreadStatus = zod.infer<typeof DISCUSSION_THREAD_STATUS_SCHEMA>;
declare const DISCUSSION_THREAD_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  namespace: zod.ZodString;
  key: zod.ZodString;
  url: zod.ZodNullable<zod.ZodString>;
  title: zod.ZodNullable<zod.ZodString>;
  status: zod.ZodEnum<{
    closed: "closed";
    open: "open";
  }>;
  premoderation: zod.ZodNullable<zod.ZodEnum<{
    all: "all";
    "new-authors": "new-authors";
    off: "off";
  }>>;
  postCount: zod.ZodNumber;
  ratingSummary: zod.ZodObject<{
    count: zod.ZodNumber;
    average: zod.ZodNumber;
    counts: zod.ZodObject<{
      "1": zod.ZodNumber;
      "2": zod.ZodNumber;
      "3": zod.ZodNumber;
      "4": zod.ZodNumber;
      "5": zod.ZodNumber;
    }, zod.core.$strict>;
  }, zod.core.$strict>;
  createdAt: zod.ZodNumber;
  lastPostAt: zod.ZodNullable<zod.ZodNumber>;
  revision: zod.ZodNumber;
}, zod.core.$strip>;
type DiscussionThread = zod.infer<typeof DISCUSSION_THREAD_SCHEMA>;
/** An attachment as readers and the API see it, with its CDN URLs. */
declare const POST_ATTACHMENT_SCHEMA: zod.ZodObject<{
  assetId: zod.ZodString;
  type: zod.ZodEnum<{
    image: "image";
    video: "video";
  }>;
  url: zod.ZodString;
  previewUrl: zod.ZodString;
}, zod.core.$strip>;
type PostAttachment = zod.infer<typeof POST_ATTACHMENT_SCHEMA>;
/** What readers see of a post's author. */
declare const POST_AUTHOR_SCHEMA: zod.ZodObject<{
  authorId: zod.ZodString;
  name: zod.ZodString;
  avatarUrl: zod.ZodNullable<zod.ZodString>;
}, zod.core.$strip>;
type PostAuthor = zod.infer<typeof POST_AUTHOR_SCHEMA>;
/** A discussion post as the server API returns it. */
declare const DISCUSSION_POST_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  threadId: zod.ZodString;
  parentId: zod.ZodNullable<zod.ZodString>;
  depth: zod.ZodNumber;
  author: zod.ZodObject<{
    authorId: zod.ZodString;
    name: zod.ZodString;
    avatarUrl: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strip>;
  body: zod.ZodString;
  title: zod.ZodNullable<zod.ZodString>;
  maskedBody: zod.ZodNullable<zod.ZodString>;
  maskedTitle: zod.ZodNullable<zod.ZodString>;
  rating: zod.ZodNullable<zod.ZodNumber>;
  verified: zod.ZodBoolean;
  status: zod.ZodEnum<{
    deleted: "deleted";
    limited: "limited";
    pending: "pending";
    published: "published";
    removed: "removed";
  }>;
  removedBy: zod.ZodNullable<zod.ZodEnum<{
    moderation: "moderation";
    moderator: "moderator";
  }>>;
  removal: zod.ZodNullable<zod.ZodObject<{
    reason: zod.ZodNullable<zod.ZodEnum<{
      duplicate: "duplicate";
      fake: "fake";
      legal: "legal";
      misleading: "misleading";
      "off-topic": "off-topic";
      other: "other";
    }>>;
    categories: zod.ZodArray<zod.ZodEnum<{
      "ai-safety": "ai-safety";
      "criminal-activity": "criminal-activity";
      harassment: "harassment";
      hate: "hate";
      "personal-information": "personal-information";
      profanity: "profanity";
      "self-harm": "self-harm";
      sexual: "sexual";
      spam: "spam";
      violence: "violence";
    }>>;
    note: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>>;
  assetId: zod.ZodNullable<zod.ZodString>;
  attachments: zod.ZodArray<zod.ZodObject<{
    assetId: zod.ZodString;
    type: zod.ZodEnum<{
      image: "image";
      video: "video";
    }>;
    url: zod.ZodString;
    previewUrl: zod.ZodString;
  }, zod.core.$strip>>;
  featured: zod.ZodBoolean;
  likes: zod.ZodNumber;
  replyCount: zod.ZodNumber;
  source: zod.ZodEnum<{
    imported: "imported";
    posted: "posted";
  }>;
  createdAt: zod.ZodNumber;
  editedAt: zod.ZodNullable<zod.ZodNumber>;
  revision: zod.ZodNumber;
}, zod.core.$strip>;
type DiscussionPost = zod.infer<typeof DISCUSSION_POST_SCHEMA>;
interface WidgetPost {
  id: string;
  parentId: string | null;
  depth: number;
  author: PostAuthor;
  body: string | null;
  title: string | null;
  rating: PostRating | null;
  verified: boolean;
  attachments: PostAttachment[];
  status: PostStatus;
  featured: boolean;
  likes: number;
  liked: boolean;
  own: boolean;
  replyCount: number;
  createdAt: number;
  editedAt: number | null;
  masked?: boolean;
  removedCategories?: ClassificationCategory[];
  replies?: WidgetPost[];
}
/** What the widget needs about the thread and the project to render. */
declare const WIDGET_THREAD_SCHEMA: zod.ZodObject<{
  threadId: zod.ZodNullable<zod.ZodString>;
  status: zod.ZodEnum<{
    closed: "closed";
    open: "open";
  }>;
  postCount: zod.ZodNumber;
  ratingSummary: zod.ZodObject<{
    count: zod.ZodNumber;
    average: zod.ZodNumber;
    counts: zod.ZodObject<{
      "1": zod.ZodNumber;
      "2": zod.ZodNumber;
      "3": zod.ZodNumber;
      "4": zod.ZodNumber;
      "5": zod.ZodNumber;
    }, zod.core.$strict>;
  }, zod.core.$strict>;
  settings: zod.ZodObject<{
    signIn: zod.ZodObject<{
      sso: zod.ZodBoolean;
      email: zod.ZodBoolean;
    }, zod.core.$strict>;
    reactions: zod.ZodBoolean;
    avatarUploaderId: zod.ZodNullable<zod.ZodString>;
    attachmentUploaderId: zod.ZodNullable<zod.ZodString>;
    sort: zod.ZodEnum<{
      newest: "newest";
      oldest: "oldest";
      top: "top";
    }>;
    theme: zod.ZodObject<{
      colorScheme: zod.ZodEnum<{
        auto: "auto";
        dark: "dark";
        light: "light";
      }>;
      light: zod.ZodObject<{
        primary: zod.ZodNullable<zod.ZodString>;
        surface: zod.ZodNullable<zod.ZodString>;
      }, zod.core.$strict>;
      dark: zod.ZodObject<{
        primary: zod.ZodNullable<zod.ZodString>;
        surface: zod.ZodNullable<zod.ZodString>;
      }, zod.core.$strict>;
      radius: zod.ZodNullable<zod.ZodNumber>;
      fontFamily: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>;
    font: zod.ZodNullable<zod.ZodObject<{
      family: zod.ZodString;
      stack: zod.ZodString;
      stylesheet: zod.ZodString;
    }, zod.core.$strip>>;
    humanCheck: zod.ZodEnum<{
      always: "always";
      invisible: "invisible";
      off: "off";
    }>;
    branding: zod.ZodBoolean;
  }, zod.core.$strip>;
}, zod.core.$strip>;
type WidgetThread = zod.infer<typeof WIDGET_THREAD_SCHEMA>;
/** Why the signed-in author can't post for now: their author record is suspended or banned. */
interface AuthorRestriction {
  status: "suspended" | "banned";
  /** When a suspension ends; `null` for a ban. */
  until: number | null;
}
interface WidgetPostPage {
  thread: WidgetThread;
  posts: WidgetPost[];
  nextCursor: string | null;
  /** The signed-in author's active rated top-level review in this thread, if any. */
  viewerReview: WidgetPost | null;
  /** The signed-in author's restriction, so the widget hides the composer; `null` otherwise. */
  restriction: AuthorRestriction | null;
}
declare const PATCH_DISCUSSION_THREAD_BODY_SCHEMA: zod.ZodObject<{
  status: zod.ZodOptional<zod.ZodEnum<{
    closed: "closed";
    open: "open";
  }>>;
  premoderation: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
    all: "all";
    "new-authors": "new-authors";
    off: "off";
  }>>>;
  title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  url: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  revision: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type PatchDiscussionThreadBody = zod.infer<typeof PATCH_DISCUSSION_THREAD_BODY_SCHEMA>;
declare const PATCH_DISCUSSION_POST_BODY_SCHEMA: zod.ZodObject<{
  featured: zod.ZodOptional<zod.ZodBoolean>;
  revision: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type PatchDiscussionPostBody = zod.infer<typeof PATCH_DISCUSSION_POST_BODY_SCHEMA>;
/**
 * One line of an import: a post with its thread and author, in the shape the importers convert
 * OpenWeb, Disqus and WordPress exports to. `id` and `parentId` are the source system's IDs.
 */
declare const DISCUSSION_IMPORT_LINE_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  parentId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  thread: zod.ZodObject<{
    namespace: zod.ZodOptional<zod.ZodString>;
    key: zod.ZodString;
    url: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    status: zod.ZodOptional<zod.ZodEnum<{
      closed: "closed";
      open: "open";
    }>>;
  }, zod.core.$strict>;
  author: zod.ZodObject<{
    id: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    name: zod.ZodString;
    email: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  }, zod.core.$strict>;
  body: zod.ZodString;
  title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  rating: zod.ZodOptional<zod.ZodNumber>;
  verified: zod.ZodOptional<zod.ZodBoolean>;
  createdAt: zod.ZodNumber;
  status: zod.ZodDefault<zod.ZodEnum<{
    deleted: "deleted";
    published: "published";
    removed: "removed";
  }>>;
  attachments: zod.ZodOptional<zod.ZodArray<zod.ZodObject<{
    url: zod.ZodString;
  }, zod.core.$strict>>>;
}, zod.core.$strict>;
type DiscussionImportLine = zod.infer<typeof DISCUSSION_IMPORT_LINE_SCHEMA>;
declare const DISCUSSION_IMPORT_BODY_SCHEMA: zod.ZodObject<{
  posts: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    parentId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    thread: zod.ZodObject<{
      namespace: zod.ZodOptional<zod.ZodString>;
      key: zod.ZodString;
      url: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      status: zod.ZodOptional<zod.ZodEnum<{
        closed: "closed";
        open: "open";
      }>>;
    }, zod.core.$strict>;
    author: zod.ZodObject<{
      id: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      name: zod.ZodString;
      email: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    }, zod.core.$strict>;
    body: zod.ZodString;
    title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    rating: zod.ZodOptional<zod.ZodNumber>;
    verified: zod.ZodOptional<zod.ZodBoolean>;
    createdAt: zod.ZodNumber;
    status: zod.ZodDefault<zod.ZodEnum<{
      deleted: "deleted";
      published: "published";
      removed: "removed";
    }>>;
    attachments: zod.ZodOptional<zod.ZodArray<zod.ZodObject<{
      url: zod.ZodString;
    }, zod.core.$strict>>>;
  }, zod.core.$strict>>;
  update: zod.ZodOptional<zod.ZodBoolean>;
  classify: zod.ZodOptional<zod.ZodBoolean>;
}, zod.core.$strict>;
type DiscussionImportBody = zod.infer<typeof DISCUSSION_IMPORT_BODY_SCHEMA>;
declare const DISCUSSION_IMPORT_RESULT_SCHEMA: zod.ZodObject<{
  imported: zod.ZodNumber;
  updated: zod.ZodNumber;
  skipped: zod.ZodNumber;
  failed: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    code: zod.ZodString;
  }, zod.core.$strip>>;
}, zod.core.$strip>;
type DiscussionImportResult = zod.infer<typeof DISCUSSION_IMPORT_RESULT_SCHEMA>;
export { WidgetPostPage as A, PatchDiscussionPostBody as C, RatingSummary as D, PostStatus as E, THREAD_KEY_MAX_LENGTH as O, POST_TITLE_MAX_LENGTH as S, PostRating as T, POST_ATTACHMENT_MAX_BYTES as _, DISCUSSION_IMPORT_MAX_LINES as a, POST_REPORT_REASON_MAX_LENGTH as b, DiscussionImportLine as c, DiscussionSettings as d, DiscussionSort as f, POST_ATTACHMENTS_MAX as g, DiscussionThreadStatus as h, DEFAULT_REVIEWS_NAMESPACE as i, ratingSummaryFromBuckets as j, WidgetPost as k, DiscussionImportResult as l, DiscussionThreadSort as m, AUTHOR_NAME_MAX_LENGTH as n, DISCUSSION_SORTS as o, DiscussionThread as p, DEFAULT_DISCUSSION_SETTINGS as r, DiscussionImportBody as s, AUTHOR_AVATAR_MAX_BYTES as t, DiscussionPost as u, POST_BODY_MAX_LENGTH as v, PatchDiscussionThreadBody as w, POST_STATUSES as x, POST_MAX_DEPTH as y };