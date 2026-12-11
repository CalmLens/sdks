// CalmLens views for React Native: the native iOS (SwiftUI) and Android (Jetpack Compose) comments,
// uploader and asset views, with the same behaviour, text and accessibility as the native SDKs.
// They are Expo native views, so an app needs a development build (not Expo Go).

import { requireNativeModule, requireNativeView } from "expo";
import { type ReactNode, useEffect, useState } from "react";
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

/** Text to replace in a view, by message key or error code, such as `{ post: "Send" }`. */
export type CalmLensMessageOverrides = Record<string, string>;

/** A comment the reader posted. */
export interface PostedComment {
  id: string;
  /** `published`, `limited`, `pending` or `removed`. */
  status: string;
  parentId: string | null;
}

export interface CalmLensCommentsProps {
  /** The comment site, with native apps on. */
  siteId: string;
  /** The thread's key, such as the article's ID. */
  thread: string;
  /**
   * The reader's commenter token (`clct_…`) your server signs for its signed-in user, a function that
   * fetches one, or null for a signed-out reader, who can read but not post.
   */
  commenterToken?: string | null | (() => Promise<string | null>);
  /** The API, `https://api.calmlens.com/v1` by default. */
  baseUrl?: string;
  /** The CDN, which serves the human check; `https://cdn.calmlens.com/v1` by default. */
  cdnBaseUrl?: string;
  messages?: CalmLensMessageOverrides;
  onCommentPosted?: (comment: PostedComment) => void;
  style?: StyleProp<ViewStyle>;
}

/** An upload the uploader finished. */
export interface UploadedFile {
  assetId: string;
  /** The moderation decision, when the uploader reveals decisions. */
  decision: string | null;
  name: string;
  contentType: string;
}

export interface CalmLensUploaderProps {
  uploaderId: string;
  /** A token your server signed for the reader (`uploadTokens.sign`), when the uploader needs one. */
  uploadToken?: string;
  /** Fetches a new token from your server for each upload, instead of `uploadToken`. */
  uploadTokens?: () => Promise<string>;
  /** Whether the reader can pick several files. */
  multiple?: boolean;
  /** The MIME types to offer, such as `image/*`; any file by default. */
  accept?: string[];
  baseUrl?: string;
  cdnBaseUrl?: string;
  messages?: CalmLensMessageOverrides;
  /** Called with each upload that wasn't rejected. */
  onUploaded?: (file: UploadedFile) => void;
  /** Called with each upload that was blocked or purged. */
  onRejected?: (file: UploadedFile) => void;
  style?: StyleProp<ViewStyle>;
}

export interface CalmLensAssetProps {
  /** The asset URL: `getAssetUrl`, or a URL your server signed. */
  src: string;
  /** Describes the content; the asset's own alt text by default, `""` for decorative. */
  alt?: string;
  /** `full` (the default) or `preview` (its still). */
  display?: "full" | "preview";
  /** The viewer's claims: their country and whether they confirmed their age. */
  viewerClaims?: { region?: string; ageConfirmed?: boolean };
  /** A lens for images. */
  lens?: string;
  /** An image transform: a selector such as `fit=cover`, or structured options. */
  transform?: string | Record<string, unknown>;
  /** The widths to offer images at. */
  widths?: number[];
  /** Whether video and audio play their adaptive stream once it is ready; true by default. */
  stream?: boolean;
  messages?: CalmLensMessageOverrides;
  /** Opens video, audio, documents and websites; the system opens them by default. */
  onOpen?: (url: string) => void;
  /** The view's size: give it a width and an aspect ratio or height. */
  style?: StyleProp<ViewStyle>;
}

type Event<T> = NativeSyntheticEvent<T>;

const CalmLens = requireNativeModule<{
  resolveUploadToken(
    requestId: string,
    token: string | null,
    message: string | null,
  ): Promise<void>;
}>("CalmLens");
const NativeComments = requireNativeView<Record<string, unknown>>(
  "CalmLens",
  "CalmLensCommentsView",
);
const NativeUploader = requireNativeView<Record<string, unknown>>(
  "CalmLens",
  "CalmLensUploaderView",
);
const NativeAsset = requireNativeView<Record<string, unknown>>("CalmLens", "CalmLensAssetView");

/**
 * A comment thread: its comments and replies, likes, edits, reports, a composer for signed-in
 * readers, and the site's human check when it asks for one. It grows to fit its comments, so put
 * it in a `ScrollView`.
 */
export function CalmLensComments({
  commenterToken,
  onCommentPosted,
  style,
  ...props
}: CalmLensCommentsProps): ReactNode {
  const token = useCommenterToken(commenterToken);
  return (
    <NativeComments
      {...props}
      commenterToken={token}
      onCommentPosted={(event: Event<PostedComment>) => onCommentPosted?.(event.nativeEvent)}
      style={style}
    />
  );
}

/** The token as a string: a function's result once it resolves, null until then. */
function useCommenterToken(token: CalmLensCommentsProps["commenterToken"]): string | null {
  const [resolved, setResolved] = useState<string | null>(typeof token === "string" ? token : null);
  useEffect(() => {
    if (typeof token !== "function") {
      setResolved(token ?? null);
      return;
    }
    let current = true;
    token().then(
      (value) => current && setResolved(value),
      () => current && setResolved(null),
    );
    return () => {
      current = false;
    };
  }, [token]);
  return resolved;
}

/**
 * Uploads files through an uploader and shows each one's progress and outcome: its moderation
 * decision when the uploader reveals decisions, else that it was submitted. Runs the uploader's
 * human check when it asks for one.
 */
export function CalmLensUploader({
  uploadTokens,
  onUploaded,
  onRejected,
  style,
  ...props
}: CalmLensUploaderProps): ReactNode {
  return (
    <NativeUploader
      {...props}
      requestsUploadTokens={uploadTokens !== undefined}
      onUploadTokenRequest={(event: Event<{ requestId: string }>) => {
        const { requestId } = event.nativeEvent;
        uploadTokens?.().then(
          (token) => CalmLens.resolveUploadToken(requestId, token, null),
          (error: unknown) =>
            CalmLens.resolveUploadToken(
              requestId,
              null,
              error instanceof Error ? error.message : String(error),
            ),
        );
      }}
      onUploaded={(event: Event<UploadedFile>) => onUploaded?.(event.nativeEvent)}
      onRejected={(event: Event<UploadedFile>) => onRejected?.(event.nativeEvent)}
      style={style}
    />
  );
}

/**
 * Shows an asset from its asset URL: images at the width that covers the view, video, audio,
 * documents and other files with a button that opens them. Age-restricted content stays behind its
 * notice until the viewer reveals it; content the CDN refuses shows the unavailable notice.
 */
export function CalmLensAsset({
  viewerClaims,
  transform,
  onOpen,
  style,
  ...props
}: CalmLensAssetProps): ReactNode {
  return (
    <NativeAsset
      {...props}
      region={viewerClaims?.region}
      ageConfirmed={viewerClaims?.ageConfirmed ?? false}
      transform={transform === undefined ? undefined : JSON.stringify(transform)}
      handlesOpen={onOpen !== undefined}
      onOpen={(event: Event<{ url: string }>) => onOpen?.(event.nativeEvent.url)}
      style={style}
    />
  );
}
