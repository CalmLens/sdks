// Load the upload client only when a reader adds a picture or attachment.
import { CalmLensError } from "../../client/CalmLensError";
import { AUTHOR_AVATAR_MAX_BYTES, POST_ATTACHMENT_MAX_BYTES } from "../../contract/Discussions";
import { createUploadController } from "../BrowserUpload";
import type { UploadControllerOptions, UploadFile } from "../UploadController";
import type { CommentsApi } from "./Api";
import type { CommentsWidgetOptions } from "./Widget";

type UploadOptions = Pick<
  CommentsWidgetOptions,
  "projectId" | "baseUrl" | "cdnBaseUrl" | "createUploadClient"
>;
const uploadOptions = ({ projectId, baseUrl, cdnBaseUrl, createUploadClient }: UploadOptions) => ({
  projectId,
  baseUrl,
  cdnBaseUrl,
  createClient: createUploadClient,
});

export function createAttachmentQueue<F extends UploadFile = File>(
  options: UploadOptions,
  started: Awaited<ReturnType<CommentsApi["startAttachments"]>>,
  replenishTokens?: () => Promise<readonly string[]>,
  accept = "image/*,video/*",
) {
  const tokens = [...started.tokens];
  return createUploadController<F>({
    uploaderId: started.uploaderId,
    accept,
    maxFileSizeInBytes: POST_ATTACHMENT_MAX_BYTES,
    multiple: true,
    maxFiles: started.tokens.length,
    // A bundle's sub-assets are decided with the post, once it's posted.
    decisionTimeoutMs: 0,
    ...uploadOptions(options),
    token: async () => {
      let token = tokens.shift();
      if (!token && replenishTokens) {
        const fresh = await replenishTokens();
        tokens.push(...fresh);
        token = tokens.shift();
      }
      if (!token) {
        throw new CalmLensError("post-attachments/too-many" as never, {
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
    maxFileSizeInBytes: AUTHOR_AVATAR_MAX_BYTES,
    ...uploadOptions(options),
    ...handlers,
  });
}
