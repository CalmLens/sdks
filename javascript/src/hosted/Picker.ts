import {
  createMediaPicker,
  MEDIA_PICKER_OPTION_NAMES,
  type MediaPicker,
  type MediaPickerOptions,
  renderPickerPreview,
} from "../ui/picker";
import { type HostedWidget, hostWidget, takeDefaults } from "./Hosted";

export type { MediaPickerOptions };
export type MediaPickerHandle = Pick<MediaPicker, "selected" | "clearSelection">;

export const hostedMediaPicker: HostedWidget<MediaPickerOptions, MediaPickerHandle> =
  /* @__PURE__ */ hostWidget<MediaPickerOptions, MediaPicker, MediaPickerHandle>({
    name: "picker",
    optionNames: MEDIA_PICKER_OPTION_NAMES,
    methods: ["clearSelection"],
    values: { selected: [] },
    withDefaults: /* @__PURE__ */ takeDefaults("baseUrl", "theme"),
    preview: renderPickerPreview,
    create: createMediaPicker,
  });
