// Load the upload client only when a reader adds a picture or attachment.
import { CalmLensError } from "../../client/CalmLensError";
import {
  COMMENT_ATTACHMENT_MAX_BYTES,
  COMMENT_ATTACHMENTS_MAX,
  COMMENTER_AVATAR_MAX_BYTES,
} from "../../contract/Comments";
import { createUploadController, type UploadControllerOptions } from "../UploadController";
import type { CommentsApi } from "./Api";
import type { CommentsWidgetOptions } from "./Widget";

const uploadOptions = ({ baseUrl, cdnBaseUrl, createUploadClient }: CommentsWidgetOptions) => ({
  baseUrl,
  cdnBaseUrl,
  createClient: createUploadClient,
});

export function createAttachmentQueue(
  options: CommentsWidgetOptions,
  started: Awaited<ReturnType<CommentsApi["startAttachments"]>>,
) {
  const tokens = [...started.tokens];
  return createUploadController<File>({
    uploaderId: started.uploaderId,
    accept: "image/*,video/*",
    maxFileSize: COMMENT_ATTACHMENT_MAX_BYTES,
    multiple: true,
    maxFiles: COMMENT_ATTACHMENTS_MAX,
    // A bundle's parts are decided with the comment, once it's posted.
    decisionTimeoutMs: 0,
    ...uploadOptions(options),
    token: () => {
      const token = tokens.shift();
      if (!token) {
        throw new CalmLensError("comment-attachments/too-many" as never, {
          message: "No uploads left",
        });
      }
      return token;
    },
  });
}

export function createAvatarQueue(
  options: CommentsWidgetOptions,
  uploaderId: string,
  handlers: Pick<UploadControllerOptions<File>, "token" | "onUploaded" | "onRejected" | "onFailed">,
) {
  return createUploadController<File>({
    uploaderId,
    accept: "image/*",
    maxFileSize: COMMENTER_AVATAR_MAX_BYTES,
    ...uploadOptions(options),
    ...handlers,
  });
}
