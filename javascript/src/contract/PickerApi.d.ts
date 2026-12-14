import * as zod from "zod";
declare const PICKER_ASSET_KINDS: readonly ["image", "video", "audio", "document", "file"];
/** What an asset is, for the picker's icon and filters. */
type PickerAssetKind = (typeof PICKER_ASSET_KINDS)[number];
declare const PICKED_ASSET_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  name: zod.ZodString;
  mimeType: zod.ZodString;
  kind: zod.ZodEnum<{
    audio: "audio";
    document: "document";
    file: "file";
    image: "image";
    video: "video";
  }>;
  size: zod.ZodNumber;
  width: zod.ZodNullable<zod.ZodNumber>;
  height: zod.ZodNullable<zod.ZodNumber>;
  folder: zod.ZodString;
  createdAt: zod.ZodNumber;
  visibility: zod.ZodEnum<{
    private: "private";
    public: "public";
  }>;
  url: zod.ZodString;
  previewUrl: zod.ZodNullable<zod.ZodString>;
  altText: zod.ZodNullable<zod.ZodString>;
}, zod.core.$strip>;
type PickedAsset = zod.infer<typeof PICKED_ASSET_SCHEMA>;
declare const PICKER_FOLDER_SCHEMA: zod.ZodObject<{
  path: zod.ZodString;
  name: zod.ZodString;
}, zod.core.$strip>;
type PickerFolder = zod.infer<typeof PICKER_FOLDER_SCHEMA>;
declare const PICKER_PAGE_SCHEMA: zod.ZodObject<{
  items: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    name: zod.ZodString;
    mimeType: zod.ZodString;
    kind: zod.ZodEnum<{
      audio: "audio";
      document: "document";
      file: "file";
      image: "image";
      video: "video";
    }>;
    size: zod.ZodNumber;
    width: zod.ZodNullable<zod.ZodNumber>;
    height: zod.ZodNullable<zod.ZodNumber>;
    folder: zod.ZodString;
    createdAt: zod.ZodNumber;
    visibility: zod.ZodEnum<{
      private: "private";
      public: "public";
    }>;
    url: zod.ZodString;
    previewUrl: zod.ZodNullable<zod.ZodString>;
    altText: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strip>>;
  folders: zod.ZodArray<zod.ZodObject<{
    path: zod.ZodString;
    name: zod.ZodString;
  }, zod.core.$strip>>;
  nextCursor: zod.ZodNullable<zod.ZodString>;
}, zod.core.$strip>;
type PickerPage = zod.infer<typeof PICKER_PAGE_SCHEMA>;
export type { PickedAsset, PickerAssetKind, PickerFolder, PickerPage };