import {
  createPhotoEditor,
  PHOTO_EDITOR_OPTION_NAMES,
  type PhotoEditorOptions,
  type PhotoEditorWidget,
  renderPhotoEditorPreview,
} from "../ui/photos";
import { type HostedWidget, hostWidget, takeDefaults } from "./Hosted";

export type { PhotoEditorOptions };
export type PhotoEditorHandle = Pick<PhotoEditorWidget, "openPicker">;

export const hostedPhotoEditor: HostedWidget<PhotoEditorOptions, PhotoEditorHandle> =
  /* @__PURE__ */ hostWidget({
    name: "photos",
    optionNames: PHOTO_EDITOR_OPTION_NAMES,
    methods: ["openPicker"],
    withDefaults: /* @__PURE__ */ takeDefaults(
      "projectId",
      "uploaderId",
      "upload",
      "token",
      "getToken",
      "tokenUrl",
      "baseUrl",
      "cdnBaseUrl",
      "createClient",
      "theme",
    ),
    preview: renderPhotoEditorPreview,
    create: createPhotoEditor,
  });
