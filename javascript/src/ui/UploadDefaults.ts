import type { CalmLensProvidedOptions } from "./UploadController";

/** The upload options a provider gives to a widget that uploads. */
export const withUploadDefaults = ({
  projectId,
  uploaderId,
  upload,
  token,
  getToken,
  tokenUrl,
  baseUrl,
  cdnBaseUrl,
  createClient,
}: CalmLensProvidedOptions<File>) =>
  Object.fromEntries(
    Object.entries({
      projectId,
      uploaderId,
      upload,
      token,
      getToken,
      tokenUrl,
      baseUrl,
      cdnBaseUrl,
      createClient,
    }).filter(([, value]) => value !== undefined),
  ) as Partial<CalmLensProvidedOptions<File>>;
