import {
  CROPPER_OPTION_NAMES,
  type CropperOptions,
  type CropperWidget,
  createCropper,
  renderCropperPreview,
} from "../ui/cropper";
import { type HostedWidget, hostWidget, takeDefaults } from "./Hosted";

export type { CropperOptions };
export type CropperHandle = Pick<CropperWidget, "getCrop">;

export const hostedCropper: HostedWidget<CropperOptions, CropperHandle> =
  /* @__PURE__ */ hostWidget({
    name: "cropper",
    optionNames: CROPPER_OPTION_NAMES,
    methods: ["getCrop"],
    withDefaults: /* @__PURE__ */ takeDefaults("messages", "theme"),
    preview: renderCropperPreview,
    create: createCropper,
  });
