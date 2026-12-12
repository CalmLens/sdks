import "./AssetModerationDecision-FHfrXwfG.js";
import { i as EventFacts, s as EventType } from "./EventCatalog-BuZiBHh7.js";
import * as zod from "zod";
declare const ACTOR_SCHEMA: zod.ZodObject<{
  type: zod.ZodEnum<{
    "api-key": "api-key";
    automated: "automated";
    system: "system";
    user: "user";
  }>;
  id: zod.ZodNullable<zod.ZodString>;
}, zod.core.$strict>;
type Actor = zod.infer<typeof ACTOR_SCHEMA>;
declare const EVENT_RESOURCE_SCHEMA: zod.ZodObject<{
  kind: zod.ZodEnum<{
    "api-key": "api-key";
    asset: "asset";
    member: "member";
  }>;
  id: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  externalId: zod.ZodOptional<zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>>;
  sequence: zod.ZodNumber;
}, zod.core.$strict>;
type EventResource = zod.infer<typeof EVENT_RESOURCE_SCHEMA>;
/** A stored event, with the portal's fields. The API and webhooks send `PUBLIC_EVENT_SCHEMA`. */
declare const EVENT_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  userId: zod.ZodOptional<zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>>;
  actor: zod.ZodObject<{
    type: zod.ZodEnum<{
      "api-key": "api-key";
      automated: "automated";
      system: "system";
      user: "user";
    }>;
    id: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>;
  type: zod.ZodEnum<{
    "api-key.created": "api-key.created";
    "api-key.deleted": "api-key.deleted";
    "api-key.revoked": "api-key.revoked";
    "appeal.resolved": "appeal.resolved";
    "appeal.submitted": "appeal.submitted";
    "asset.age-restricted": "asset.age-restricted";
    "asset.allowed": "asset.allowed";
    "asset.blocked": "asset.blocked";
    "asset.classified": "asset.classified";
    "asset.content-removed": "asset.content-removed";
    "asset.deleted": "asset.deleted";
    "asset.failed": "asset.failed";
    "asset.hash-matched": "asset.hash-matched";
    "asset.limited": "asset.limited";
    "asset.link-flagged": "asset.link-flagged";
    "asset.media-ready": "asset.media-ready";
    "asset.progress-updated": "asset.progress-updated";
    "asset.purged": "asset.purged";
    "asset.region-restricted": "asset.region-restricted";
    "asset.replaced": "asset.replaced";
    "asset.reported": "asset.reported";
    "asset.restored": "asset.restored";
    "asset.retried": "asset.retried";
    "asset.review-completed": "asset.review-completed";
    "asset.review-requested": "asset.review-requested";
    "asset.tagged": "asset.tagged";
    "asset.trashed": "asset.trashed";
    "asset.uploaded": "asset.uploaded";
    "author.deleted": "author.deleted";
    "author.profile-changed": "author.profile-changed";
    "author.signal-detected": "author.signal-detected";
    "author.status-changed": "author.status-changed";
    "comment-site.import-completed": "comment-site.import-completed";
    "comment-thread.closed": "comment-thread.closed";
    "comment-thread.reopened": "comment-thread.reopened";
    "comment.deleted": "comment.deleted";
    "comment.featured": "comment.featured";
    "comment.posted": "comment.posted";
    "comment.published": "comment.published";
    "comment.removed": "comment.removed";
    "comment.restored": "comment.restored";
    "connection.action-taken": "connection.action-taken";
    "connection.connected": "connection.connected";
    "connection.disconnected": "connection.disconnected";
    "connector.disabled": "connector.disabled";
    "project.invitation-sent": "project.invitation-sent";
    "project.member-joined": "project.member-joined";
    "project.member-left": "project.member-left";
    "project.member-removed": "project.member-removed";
    "project.member-role-changed": "project.member-role-changed";
    "project.transferred": "project.transferred";
    "uploader.daily-limit-reached": "uploader.daily-limit-reached";
    "usage.free-uploads-exhausted": "usage.free-uploads-exhausted";
    "usage.uploads-paused": "usage.uploads-paused";
  }>;
  severity: zod.ZodEnum<{
    high: "high";
    low: "low";
  }>;
  title: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  description: zod.ZodOptional<zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>>;
  resourceId: zod.ZodOptional<zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>>;
  resourceExternalId: zod.ZodOptional<zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>>;
  resourceSequence: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  facts: zod.ZodArray<zod.ZodObject<{
    key: zod.ZodString;
    value: zod.ZodUnknown & zod.ZodType<{} | null, unknown, zod.core.$ZodTypeInternals<{} | null, unknown>>;
    url: zod.ZodOptional<zod.ZodString>;
  }, zod.core.$strict>>;
  notify: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
  createdAt: zod.ZodNumber;
  updatedAt: zod.ZodOptional<zod.ZodNumber>;
  readAt: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
}, zod.core.$strict>;
type Event = zod.infer<typeof EVENT_SCHEMA>;
/** An event as `GET /events` lists it and webhooks deliver it. */
declare const PUBLIC_EVENT_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  actor: zod.ZodObject<{
    type: zod.ZodEnum<{
      "api-key": "api-key";
      automated: "automated";
      system: "system";
      user: "user";
    }>;
    id: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>;
  type: zod.ZodEnum<{
    "api-key.created": "api-key.created";
    "api-key.deleted": "api-key.deleted";
    "api-key.revoked": "api-key.revoked";
    "appeal.resolved": "appeal.resolved";
    "appeal.submitted": "appeal.submitted";
    "asset.age-restricted": "asset.age-restricted";
    "asset.allowed": "asset.allowed";
    "asset.blocked": "asset.blocked";
    "asset.classified": "asset.classified";
    "asset.content-removed": "asset.content-removed";
    "asset.deleted": "asset.deleted";
    "asset.failed": "asset.failed";
    "asset.hash-matched": "asset.hash-matched";
    "asset.limited": "asset.limited";
    "asset.link-flagged": "asset.link-flagged";
    "asset.media-ready": "asset.media-ready";
    "asset.progress-updated": "asset.progress-updated";
    "asset.purged": "asset.purged";
    "asset.region-restricted": "asset.region-restricted";
    "asset.replaced": "asset.replaced";
    "asset.reported": "asset.reported";
    "asset.restored": "asset.restored";
    "asset.retried": "asset.retried";
    "asset.review-completed": "asset.review-completed";
    "asset.review-requested": "asset.review-requested";
    "asset.tagged": "asset.tagged";
    "asset.trashed": "asset.trashed";
    "asset.uploaded": "asset.uploaded";
    "author.deleted": "author.deleted";
    "author.profile-changed": "author.profile-changed";
    "author.signal-detected": "author.signal-detected";
    "author.status-changed": "author.status-changed";
    "comment-site.import-completed": "comment-site.import-completed";
    "comment-thread.closed": "comment-thread.closed";
    "comment-thread.reopened": "comment-thread.reopened";
    "comment.deleted": "comment.deleted";
    "comment.featured": "comment.featured";
    "comment.posted": "comment.posted";
    "comment.published": "comment.published";
    "comment.removed": "comment.removed";
    "comment.restored": "comment.restored";
    "connection.action-taken": "connection.action-taken";
    "connection.connected": "connection.connected";
    "connection.disconnected": "connection.disconnected";
    "connector.disabled": "connector.disabled";
    "project.invitation-sent": "project.invitation-sent";
    "project.member-joined": "project.member-joined";
    "project.member-left": "project.member-left";
    "project.member-removed": "project.member-removed";
    "project.member-role-changed": "project.member-role-changed";
    "project.transferred": "project.transferred";
    "uploader.daily-limit-reached": "uploader.daily-limit-reached";
    "usage.free-uploads-exhausted": "usage.free-uploads-exhausted";
    "usage.uploads-paused": "usage.uploads-paused";
  }>;
  severity: zod.ZodEnum<{
    high: "high";
    low: "low";
  }>;
  title: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  description: zod.ZodOptional<zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>>;
  resource: zod.ZodNullable<zod.ZodObject<{
    kind: zod.ZodEnum<{
      "api-key": "api-key";
      asset: "asset";
      member: "member";
    }>;
    id: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
    externalId: zod.ZodOptional<zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>>;
    sequence: zod.ZodNumber;
  }, zod.core.$strict>>;
  facts: zod.ZodArray<zod.ZodObject<{
    key: zod.ZodString;
    value: zod.ZodUnknown & zod.ZodType<{} | null, unknown, zod.core.$ZodTypeInternals<{} | null, unknown>>;
    url: zod.ZodOptional<zod.ZodString>;
  }, zod.core.$strict>>;
  createdAt: zod.ZodNumber;
}, zod.core.$strict>;
type PublicEvent = zod.infer<typeof PUBLIC_EVENT_SCHEMA>;
/** `Event` narrowed by `type`, with typed `facts`. */
type TypedEvent = { [TType in EventType]: Omit<PublicEvent, "type" | "facts"> & {
  type: TType;
  facts: EventFacts<TType>;
}; }[EventType];
export { Actor as i, EventResource as n, TypedEvent as r, Event as t };