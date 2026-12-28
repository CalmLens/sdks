import * as zod from "zod";
declare const AUTHOR_SIGNAL_SCHEMA: zod.ZodObject<{
  kind: zod.ZodEnum<{
    repetition: "repetition";
    velocity: "velocity";
  }>;
  assetId: zod.ZodString;
  reason: zod.ZodString;
  outcome: zod.ZodEnum<{
    none: "none";
    strike: "strike";
    watch: "watch";
  }>;
  createdAt: zod.ZodNumber;
}, zod.core.$strip>;
type AuthorSignal = zod.infer<typeof AUTHOR_SIGNAL_SCHEMA>;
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
 * The profile hosted Discussions keeps for an author who participates in discussions: their display
 * name, picture, email and reply-email setting. Authors that only your uploads name have none (`null`).
 */
declare const AUTHOR_PROFILE_SCHEMA: zod.ZodObject<{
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
  publishedPosts: zod.ZodNumber;
  createdAt: zod.ZodNumber;
}, zod.core.$strip>;
type AuthorProfile = zod.infer<typeof AUTHOR_PROFILE_SCHEMA>;
/** The signed-in author's profile as the Discussions widgets and browser API see it. */
declare const WIDGET_AUTHOR_SCHEMA: zod.ZodObject<{
  authorId: zod.ZodString;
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
  publishedPosts: zod.ZodNumber;
  createdAt: zod.ZodNumber;
  lastSeenAt: zod.ZodNumber;
}, zod.core.$strip>;
type WidgetAuthor = zod.infer<typeof WIDGET_AUTHOR_SCHEMA>;
declare const AUTHOR_SESSION_SCHEMA: zod.ZodObject<{
  session: zod.ZodString;
  expiresAt: zod.ZodNumber;
  author: zod.ZodObject<{
    authorId: zod.ZodString;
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
    publishedPosts: zod.ZodNumber;
    createdAt: zod.ZodNumber;
    lastSeenAt: zod.ZodNumber;
  }, zod.core.$strip>;
  skipHumanCheck: zod.ZodOptional<zod.ZodLiteral<true>>;
}, zod.core.$strip>;
type AuthorSession = zod.infer<typeof AUTHOR_SESSION_SCHEMA>;
type WidgetAuthorSession = AuthorSession;
declare const AUTHOR_SCHEMA: zod.ZodObject<{
  authorId: zod.ZodString;
  status: zod.ZodEnum<{
    active: "active";
    banned: "banned";
    suspended: "suspended";
    watched: "watched";
  }>;
  statusUntil: zod.ZodNullable<zod.ZodNumber>;
  statusReason: zod.ZodNullable<zod.ZodString>;
  statusActor: zod.ZodNullable<zod.ZodObject<{
    type: zod.ZodEnum<{
      "api-key": "api-key";
      automated: "automated";
      system: "system";
      user: "user";
    }>;
    id: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>>;
  statusChangedAt: zod.ZodNullable<zod.ZodNumber>;
  strikes: zod.ZodNumber;
  lastStrikeAt: zod.ZodNullable<zod.ZodNumber>;
  firstSeenAt: zod.ZodNumber;
  lastSeenAt: zod.ZodNumber;
  revision: zod.ZodNumber;
  profile: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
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
    publishedPosts: zod.ZodNumber;
    createdAt: zod.ZodNumber;
  }, zod.core.$strip>>>;
}, zod.core.$strip>;
type Author = zod.infer<typeof AUTHOR_SCHEMA>;
/** Everything CalmLens holds about an author: their record and profile, posts and likes. */
declare const AUTHOR_EXPORT_SCHEMA: zod.ZodObject<{
  author: zod.ZodObject<{
    authorId: zod.ZodString;
    status: zod.ZodEnum<{
      active: "active";
      banned: "banned";
      suspended: "suspended";
      watched: "watched";
    }>;
    statusUntil: zod.ZodNullable<zod.ZodNumber>;
    statusReason: zod.ZodNullable<zod.ZodString>;
    statusActor: zod.ZodNullable<zod.ZodObject<{
      type: zod.ZodEnum<{
        "api-key": "api-key";
        automated: "automated";
        system: "system";
        user: "user";
      }>;
      id: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>>;
    statusChangedAt: zod.ZodNullable<zod.ZodNumber>;
    strikes: zod.ZodNumber;
    lastStrikeAt: zod.ZodNullable<zod.ZodNumber>;
    firstSeenAt: zod.ZodNumber;
    lastSeenAt: zod.ZodNumber;
    revision: zod.ZodNumber;
    profile: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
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
      publishedPosts: zod.ZodNumber;
      createdAt: zod.ZodNumber;
    }, zod.core.$strip>>>;
  }, zod.core.$strip>;
  posts: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    threadNamespace: zod.ZodString;
    threadKey: zod.ZodString;
    threadUrl: zod.ZodNullable<zod.ZodString>;
    parentId: zod.ZodNullable<zod.ZodString>;
    body: zod.ZodString;
    attachments: zod.ZodArray<zod.ZodObject<{
      assetId: zod.ZodString;
      type: zod.ZodEnum<{
        audio: "audio";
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
    revision: zod.ZodNumber;
  }, zod.core.$strip>>;
  likes: zod.ZodArray<zod.ZodObject<{
    postId: zod.ZodString;
    createdAt: zod.ZodNumber;
  }, zod.core.$strip>>;
}, zod.core.$strip>;
type AuthorExport = zod.infer<typeof AUTHOR_EXPORT_SCHEMA>;
/** What the widget's own export gives an author. */
declare const WIDGET_AUTHOR_EXPORT_SCHEMA: zod.ZodObject<{
  author: zod.ZodObject<{
    authorId: zod.ZodString;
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
    publishedPosts: zod.ZodNumber;
    createdAt: zod.ZodNumber;
    lastSeenAt: zod.ZodNumber;
  }, zod.core.$strip>;
  posts: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    threadNamespace: zod.ZodString;
    threadKey: zod.ZodString;
    threadUrl: zod.ZodNullable<zod.ZodString>;
    parentId: zod.ZodNullable<zod.ZodString>;
    body: zod.ZodString;
    attachments: zod.ZodArray<zod.ZodObject<{
      assetId: zod.ZodString;
      type: zod.ZodEnum<{
        audio: "audio";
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
    revision: zod.ZodNumber;
  }, zod.core.$strip>>;
  likes: zod.ZodArray<zod.ZodObject<{
    postId: zod.ZodString;
    createdAt: zod.ZodNumber;
  }, zod.core.$strip>>;
}, zod.core.$strip>;
type WidgetAuthorExport = zod.infer<typeof WIDGET_AUTHOR_EXPORT_SCHEMA>;
declare const AUTHOR_UPDATE_BODY_SCHEMA: zod.ZodObject<{
  status: zod.ZodEnum<{
    active: "active";
    banned: "banned";
    suspended: "suspended";
    watched: "watched";
  }>;
  statusUntil: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  reason: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  revision: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type AuthorUpdateBody = zod.infer<typeof AUTHOR_UPDATE_BODY_SCHEMA>;
export { AuthorSignal as a, WidgetAuthorExport as c, AuthorProfile as i, WidgetAuthorSession as l, AuthorAvatar as n, AuthorUpdateBody as o, AuthorExport as r, WidgetAuthor as s, Author as t };