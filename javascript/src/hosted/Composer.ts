import {
  COMPOSER_OPTION_NAMES,
  type ComposerOptions,
  type ComposerWidget,
  createComposer,
  renderComposerPreview,
} from "../ui/composer";
import { type HostedWidget, hostWidget, takeDefaults } from "./Hosted";

export type { ComposerOptions };
export type ComposerHandle = Pick<ComposerWidget, "value" | "files" | "clear" | "focus">;

const withDefaults = /* @__PURE__ */ takeDefaults(
  "projectId",
  "uploaderId",
  "upload",
  "token",
  "getToken",
  "tokenUrl",
  "baseUrl",
  "cdnBaseUrl",
  "theme",
);

export const hostedComposer: HostedWidget<ComposerOptions, ComposerHandle> =
  /* @__PURE__ */ hostWidget<ComposerOptions, ComposerWidget, ComposerHandle>({
    name: "composer",
    optionNames: COMPOSER_OPTION_NAMES,
    methods: ["clear", "focus"],
    values: { value: "", files: [] },
    withDefaults: (options, defaults) =>
      withDefaults(
        { ...options, createUploadClient: options.createUploadClient ?? defaults.createClient },
        defaults,
      ),
    preview: renderComposerPreview,
    create: createComposer,
  });
