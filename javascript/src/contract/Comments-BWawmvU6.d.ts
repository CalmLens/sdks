import "./Asset-BwvExJ_l.js";
import * as zod from "zod";
/**
 * CalmLens Comments: hosted comment threads for a project's pages. Every comment (and each edit) is an
 * ordinary text upload with the commenter as its author and the comments it replies to as its
 * context, so it is decided by the project's policy like any other upload, held for review the same
 * way, and counts towards the author's strikes. A comment's status follows its upload's decision.
 */
declare const COMMENT_BODY_MAX_LENGTH = 5000;
declare const COMMENT_THREAD_KEY_MAX_LENGTH = 256;
declare const COMMENT_MAX_DEPTH = 5;
declare const COMMENTER_NAME_MAX_LENGTH = 64;
declare const COMMENT_REPORT_REASON_MAX_LENGTH = 500;
/** Lines one import request may hold. */
declare const COMMENT_IMPORT_MAX_LINES = 1000;
/** Pictures and videos one comment may carry. */
declare const COMMENT_ATTACHMENTS_MAX = 4;
/** The largest attachment a reader may upload, in bytes. */
declare const COMMENT_ATTACHMENT_MAX_BYTES: number;
declare const COMMENT_SORTS: readonly ["newest", "oldest", "top"];
declare const COMMENT_SORT_SCHEMA: zod.ZodEnum<{
  newest: "newest";
  oldest: "oldest";
  top: "top";
}>;
type CommentSort = zod.infer<typeof COMMENT_SORT_SCHEMA>;
declare const COMMENT_SETTINGS_SCHEMA: zod.ZodObject<{
  enabled: zod.ZodBoolean;
  signIn: zod.ZodObject<{
    sso: zod.ZodBoolean;
    email: zod.ZodBoolean;
  }, zod.core.$strict>;
  premoderation: zod.ZodEnum<{
    all: "all";
    "new-commenters": "new-commenters";
    off: "off";
  }>;
  newCommenterComments: zod.ZodNumber;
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
type CommentSettings = zod.infer<typeof COMMENT_SETTINGS_SCHEMA>;
declare const DEFAULT_COMMENT_SETTINGS: CommentSettings;
/**
 * A comment's status: `published` (shown), `limited` (shown, with reduced reach: below published
 * comments), `pending` (being moderated or waiting for a moderator; shown only to its author),
 * `removed` (by moderation or a moderator) or `deleted` (by its author or an erasure). Removed and
 * deleted comments with replies stay as placeholders so their replies keep their place.
 */
declare const COMMENT_STATUSES: readonly ["published", "limited", "pending", "removed", "deleted"];
declare const COMMENT_STATUS_SCHEMA: zod.ZodEnum<{
  deleted: "deleted";
  limited: "limited";
  pending: "pending";
  published: "published";
  removed: "removed";
}>;
type CommentStatus = zod.infer<typeof COMMENT_STATUS_SCHEMA>;
declare const COMMENT_THREAD_STATUS_SCHEMA: zod.ZodEnum<{
  closed: "closed";
  open: "open";
}>;
type CommentThreadStatus = zod.infer<typeof COMMENT_THREAD_STATUS_SCHEMA>;
declare const COMMENT_THREAD_SCHEMA: zod.ZodObject<{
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
    "new-commenters": "new-commenters";
    off: "off";
  }>>;
  commentCount: zod.ZodNumber;
  createdAt: zod.ZodNumber;
  lastCommentAt: zod.ZodNullable<zod.ZodNumber>;
  revision: zod.ZodNumber;
}, zod.core.$strip>;
type CommentThread = zod.infer<typeof COMMENT_THREAD_SCHEMA>;
/** An attachment as readers and the API see it, with its CDN URLs. */
declare const COMMENT_ATTACHMENT_SCHEMA: zod.ZodObject<{
  assetId: zod.ZodString;
  type: zod.ZodEnum<{
    image: "image";
    video: "video";
  }>;
  url: zod.ZodString;
  previewUrl: zod.ZodString;
}, zod.core.$strip>;
type CommentAttachment = zod.infer<typeof COMMENT_ATTACHMENT_SCHEMA>;
/** The largest picture a commenter may upload, in bytes. */
declare const COMMENTER_AVATAR_MAX_BYTES: number;
declare const AUTHOR_AVATAR_SCHEMA: zod.ZodObject<{
  assetId: zod.ZodString;
  source: zod.ZodEnum<{
    sso: "sso";
    upload: "upload";
  }>;
  status: zod.ZodEnum<{
    allowed: "allowed";
    blocked: "blocked";
    pending: "pending";
  }>;
  url: zod.ZodNullable<zod.ZodString>;
}, zod.core.$strip>;
type AuthorAvatar = zod.infer<typeof AUTHOR_AVATAR_SCHEMA>;
/**
 * The profile hosted Comments keeps for an author who reads and comments in a project: their display
 * name, picture and reply-email setting. Authors that only your uploads name have none.
 */
declare const AUTHOR_PROFILE_SCHEMA: zod.ZodObject<{
  projectId: zod.ZodString;
  externalId: zod.ZodNullable<zod.ZodString>;
  name: zod.ZodString;
  avatar: zod.ZodNullable<zod.ZodObject<{
    assetId: zod.ZodString;
    source: zod.ZodEnum<{
      sso: "sso";
      upload: "upload";
    }>;
    status: zod.ZodEnum<{
      allowed: "allowed";
      blocked: "blocked";
      pending: "pending";
    }>;
    url: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strip>>;
  email: zod.ZodNullable<zod.ZodString>;
  replyEmails: zod.ZodBoolean;
  publishedComments: zod.ZodNumber;
  createdAt: zod.ZodNumber;
}, zod.core.$strip>;
type AuthorProfile = zod.infer<typeof AUTHOR_PROFILE_SCHEMA>;
declare const COMMENTER_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  externalId: zod.ZodNullable<zod.ZodString>;
  name: zod.ZodString;
  avatar: zod.ZodNullable<zod.ZodObject<{
    assetId: zod.ZodString;
    source: zod.ZodEnum<{
      sso: "sso";
      upload: "upload";
    }>;
    status: zod.ZodEnum<{
      allowed: "allowed";
      blocked: "blocked";
      pending: "pending";
    }>;
    url: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strip>>;
  email: zod.ZodNullable<zod.ZodString>;
  replyEmails: zod.ZodBoolean;
  publishedComments: zod.ZodNumber;
  createdAt: zod.ZodNumber;
  lastSeenAt: zod.ZodNumber;
}, zod.core.$strip>;
type Commenter = zod.infer<typeof COMMENTER_SCHEMA>;
/** What readers see of a commenter. */
declare const COMMENT_AUTHOR_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  name: zod.ZodString;
  avatarUrl: zod.ZodNullable<zod.ZodString>;
}, zod.core.$strip>;
type CommentAuthor = zod.infer<typeof COMMENT_AUTHOR_SCHEMA>;
/** A comment as the server API returns it. */
declare const COMMENT_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  threadId: zod.ZodString;
  parentId: zod.ZodNullable<zod.ZodString>;
  depth: zod.ZodNumber;
  author: zod.ZodObject<{
    id: zod.ZodString;
    name: zod.ZodString;
    avatarUrl: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strip>;
  body: zod.ZodString;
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
}, zod.core.$strip>;
type Comment = zod.infer<typeof COMMENT_SCHEMA>;
interface WidgetComment {
  id: string;
  parentId: string | null;
  depth: number;
  author: CommentAuthor;
  body: string | null;
  attachments: CommentAttachment[];
  status: CommentStatus;
  featured: boolean;
  likes: number;
  liked: boolean;
  own: boolean;
  replyCount: number;
  createdAt: number;
  editedAt: number | null;
  replies?: WidgetComment[];
}
/** What the widget needs about the thread and the project to render. */
declare const WIDGET_THREAD_SCHEMA: zod.ZodObject<{
  threadId: zod.ZodNullable<zod.ZodString>;
  status: zod.ZodEnum<{
    closed: "closed";
    open: "open";
  }>;
  commentCount: zod.ZodNumber;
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
/** Why the signed-in reader can't comment for now: their author record is suspended or banned. */
interface CommenterRestriction {
  status: "suspended" | "banned";
  /** When a suspension ends; `null` for a ban. */
  until: number | null;
}
interface WidgetCommentPage {
  thread: WidgetThread;
  comments: WidgetComment[];
  nextCursor: string | null;
  /** The signed-in reader's restriction, so the widget hides the comment box; `null` otherwise. */
  restriction: CommenterRestriction | null;
}
declare const COMMENTER_SESSION_SCHEMA: zod.ZodObject<{
  session: zod.ZodString;
  expiresAt: zod.ZodNumber;
  commenter: zod.ZodObject<{
    id: zod.ZodString;
    projectId: zod.ZodString;
    externalId: zod.ZodNullable<zod.ZodString>;
    name: zod.ZodString;
    avatar: zod.ZodNullable<zod.ZodObject<{
      assetId: zod.ZodString;
      source: zod.ZodEnum<{
        sso: "sso";
        upload: "upload";
      }>;
      status: zod.ZodEnum<{
        allowed: "allowed";
        blocked: "blocked";
        pending: "pending";
      }>;
      url: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strip>>;
    email: zod.ZodNullable<zod.ZodString>;
    replyEmails: zod.ZodBoolean;
    publishedComments: zod.ZodNumber;
    createdAt: zod.ZodNumber;
    lastSeenAt: zod.ZodNumber;
  }, zod.core.$strip>;
}, zod.core.$strip>;
type CommenterSession = zod.infer<typeof COMMENTER_SESSION_SCHEMA>;
declare const PATCH_COMMENT_THREAD_BODY_SCHEMA: zod.ZodObject<{
  status: zod.ZodOptional<zod.ZodEnum<{
    closed: "closed";
    open: "open";
  }>>;
  premoderation: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
    all: "all";
    "new-commenters": "new-commenters";
    off: "off";
  }>>>;
  title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  url: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
}, zod.core.$strict>;
type PatchCommentThreadBody = zod.infer<typeof PATCH_COMMENT_THREAD_BODY_SCHEMA>;
declare const PATCH_COMMENT_BODY_SCHEMA: zod.ZodObject<{
  featured: zod.ZodOptional<zod.ZodBoolean>;
  status: zod.ZodOptional<zod.ZodEnum<{
    published: "published";
    removed: "removed";
  }>>;
}, zod.core.$strict>;
type PatchCommentBody = zod.infer<typeof PATCH_COMMENT_BODY_SCHEMA>;
/**
 * One line of an import: a comment with its thread and author, in the shape the importers convert
 * OpenWeb, Disqus and WordPress exports to. `id` and `parentId` are the source system's IDs.
 */
declare const COMMENT_IMPORT_LINE_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  parentId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  thread: zod.ZodObject<{
    namespace: zod.ZodOptional<zod.ZodString>;
    key: zod.ZodString;
    url: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  }, zod.core.$strict>;
  author: zod.ZodObject<{
    id: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    name: zod.ZodString;
    email: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  }, zod.core.$strict>;
  body: zod.ZodString;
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
type CommentImportLine = zod.infer<typeof COMMENT_IMPORT_LINE_SCHEMA>;
declare const COMMENT_IMPORT_BODY_SCHEMA: zod.ZodObject<{
  comments: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    parentId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    thread: zod.ZodObject<{
      namespace: zod.ZodOptional<zod.ZodString>;
      key: zod.ZodString;
      url: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    }, zod.core.$strict>;
    author: zod.ZodObject<{
      id: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      name: zod.ZodString;
      email: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    }, zod.core.$strict>;
    body: zod.ZodString;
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
type CommentImportBody = zod.infer<typeof COMMENT_IMPORT_BODY_SCHEMA>;
declare const COMMENT_IMPORT_RESULT_SCHEMA: zod.ZodObject<{
  imported: zod.ZodNumber;
  updated: zod.ZodNumber;
  skipped: zod.ZodNumber;
  failed: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    code: zod.ZodString;
  }, zod.core.$strip>>;
}, zod.core.$strip>;
type CommentImportResult = zod.infer<typeof COMMENT_IMPORT_RESULT_SCHEMA>;
/** What the widget's own export gives a reader. */
declare const COMMENTER_EXPORT_SCHEMA: zod.ZodObject<{
  commenter: zod.ZodObject<{
    id: zod.ZodString;
    projectId: zod.ZodString;
    externalId: zod.ZodNullable<zod.ZodString>;
    name: zod.ZodString;
    avatar: zod.ZodNullable<zod.ZodObject<{
      assetId: zod.ZodString;
      source: zod.ZodEnum<{
        sso: "sso";
        upload: "upload";
      }>;
      status: zod.ZodEnum<{
        allowed: "allowed";
        blocked: "blocked";
        pending: "pending";
      }>;
      url: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strip>>;
    email: zod.ZodNullable<zod.ZodString>;
    replyEmails: zod.ZodBoolean;
    publishedComments: zod.ZodNumber;
    createdAt: zod.ZodNumber;
    lastSeenAt: zod.ZodNumber;
  }, zod.core.$strip>;
  comments: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    threadNamespace: zod.ZodString;
    threadKey: zod.ZodString;
    threadUrl: zod.ZodNullable<zod.ZodString>;
    parentId: zod.ZodNullable<zod.ZodString>;
    body: zod.ZodString;
    attachments: zod.ZodArray<zod.ZodObject<{
      assetId: zod.ZodString;
      type: zod.ZodEnum<{
        image: "image";
        video: "video";
      }>;
      url: zod.ZodString;
      previewUrl: zod.ZodString;
    }, zod.core.$strip>>;
    status: zod.ZodEnum<{
      deleted: "deleted";
      limited: "limited";
      pending: "pending";
      published: "published";
      removed: "removed";
    }>;
    createdAt: zod.ZodNumber;
    editedAt: zod.ZodNullable<zod.ZodNumber>;
  }, zod.core.$strip>>;
  likes: zod.ZodArray<zod.ZodObject<{
    commentId: zod.ZodString;
    createdAt: zod.ZodNumber;
  }, zod.core.$strip>>;
}, zod.core.$strip>;
type CommenterExport = zod.infer<typeof COMMENTER_EXPORT_SCHEMA>;
export { WidgetCommentPage as A, Commenter as C, PatchCommentBody as D, DEFAULT_COMMENT_SETTINGS as E, PatchCommentThreadBody as O, CommentThreadStatus as S, CommenterSession as T, CommentImportResult as _, COMMENT_ATTACHMENTS_MAX as a, CommentStatus as b, COMMENT_IMPORT_MAX_LINES as c, COMMENT_SORTS as d, COMMENT_STATUSES as f, CommentImportLine as g, CommentImportBody as h, COMMENTER_NAME_MAX_LENGTH as i, WidgetComment as k, COMMENT_MAX_DEPTH as l, Comment as m, AuthorProfile as n, COMMENT_ATTACHMENT_MAX_BYTES as o, COMMENT_THREAD_KEY_MAX_LENGTH as p, COMMENTER_AVATAR_MAX_BYTES as r, COMMENT_BODY_MAX_LENGTH as s, AuthorAvatar as t, COMMENT_REPORT_REASON_MAX_LENGTH as u, CommentSettings as v, CommenterExport as w, CommentThread as x, CommentSort as y };