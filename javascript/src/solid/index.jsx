// Solid components for every CalmLens widget. They ship as source, as Solid libraries do, so your
// app's own compiler builds them for the page and the server.
import {
  hostedAsset,
  hostedAudio,
  hostedChat,
  hostedComments,
  hostedComposer,
  hostedCropper,
  hostedDocument,
  hostedFilmstrip,
  hostedImage,
  hostedMediaPicker,
  hostedPageStrip,
  hostedPhotoEditor,
  hostedReportDialog,
  hostedReviewQueue,
  hostedReviews,
  hostedSpreadsheet,
  hostedText,
  hostedUploader,
  hostedVideo,
  hostedWaveform,
} from "../hosted.js";
import { createWidget } from "./Widget.jsx";

export * from "../ui.js";
export { CalmLensProvider, createCalmLensUpload } from "./Provider.jsx";

export const CalmLensAsset = /* @__PURE__ */ createWidget(hostedAsset);
export const CalmLensAudio = /* @__PURE__ */ createWidget(hostedAudio);
export const CalmLensChat = /* @__PURE__ */ createWidget(hostedChat);
export const CalmLensComments = /* @__PURE__ */ createWidget(hostedComments);
export const CalmLensComposer = /* @__PURE__ */ createWidget(hostedComposer);
export const CalmLensCropper = /* @__PURE__ */ createWidget(hostedCropper);
export const CalmLensDocument = /* @__PURE__ */ createWidget(hostedDocument);
export const CalmLensFilmstrip = /* @__PURE__ */ createWidget(hostedFilmstrip);
export const CalmLensImage = /* @__PURE__ */ createWidget(hostedImage);
export const CalmLensMediaPicker = /* @__PURE__ */ createWidget(hostedMediaPicker);
export const CalmLensPageStrip = /* @__PURE__ */ createWidget(hostedPageStrip);
export const CalmLensPhotoEditor = /* @__PURE__ */ createWidget(hostedPhotoEditor);
export const CalmLensReportDialog = /* @__PURE__ */ createWidget(hostedReportDialog);
export const CalmLensReviewQueue = /* @__PURE__ */ createWidget(hostedReviewQueue);
export const CalmLensReviews = /* @__PURE__ */ createWidget(hostedReviews);
export const CalmLensSpreadsheet = /* @__PURE__ */ createWidget(hostedSpreadsheet);
export const CalmLensText = /* @__PURE__ */ createWidget(hostedText);
export const CalmLensUploader = /* @__PURE__ */ createWidget(hostedUploader);
export const CalmLensVideo = /* @__PURE__ */ createWidget(hostedVideo);
export const CalmLensWaveform = /* @__PURE__ */ createWidget(hostedWaveform);
