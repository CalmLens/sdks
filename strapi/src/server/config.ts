/** The plugin's settings, from `config/plugins.ts` under `calmlens.config`. */
export interface CalmLensPluginConfig {
  /** A project API key, from `env("CALMLENS_API_KEY")`. Never commit it. */
  apiKey: string;
  /** The project the API key belongs to. */
  projectId: string;
  /** The signing secret of the CalmLens webhook connector that sends later decisions. */
  webhookSecret?: string;
  /**
   * The content types to moderate, by UID, each with the fields to read (every string, text, rich
   * text and Blocks field, in components and dynamic zones too, when `fields` is unset).
   */
  contentTypes: Record<string, { fields?: string[] }>;
  /** Whether age-restricted content is published. Default `hold`: Strapi has no age check. */
  ageRestricted: "show" | "hold";
  /**
   * What happens when CalmLens can't be reached or fails to classify. `hold` (the default) keeps
   * the content unpublished, so nothing unmoderated goes out; `show` publishes it unmoderated.
   */
  onError: "show" | "hold";
  /**
   * For content types without Draft & Publish, which have no unpublished state: whether a later
   * block (a reviewer's decision) deletes the entry. Off by default, so only a log records it.
   */
  deleteBlocked: boolean;
  /** Overrides for a CalmLens development instance; leave unset in production. */
  baseUrl?: string;
  cdnBaseUrl?: string;
}

export const defaultConfig: Omit<CalmLensPluginConfig, "apiKey" | "projectId"> & {
  apiKey: string;
  projectId: string;
} = {
  apiKey: "",
  projectId: "",
  contentTypes: {},
  ageRestricted: "hold",
  onError: "hold",
  deleteBlocked: false,
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Throws when the settings can't work, so Strapi stops at startup with the reason. */
export const validateConfig = (config: unknown): void => {
  if (!isObject(config)) throw new Error("calmlens: config must be an object");
  const { apiKey, projectId, contentTypes, ageRestricted, onError } = config;
  if (typeof apiKey !== "string" || !apiKey)
    throw new Error("calmlens: set config.apiKey, such as env('CALMLENS_API_KEY')");
  if (typeof projectId !== "string" || !projectId)
    throw new Error("calmlens: set config.projectId, such as env('CALMLENS_PROJECT_ID')");
  if (!isObject(contentTypes)) throw new Error("calmlens: config.contentTypes must be an object");
  for (const [uid, settings] of Object.entries(contentTypes)) {
    if (!isObject(settings)) throw new Error(`calmlens: contentTypes["${uid}"] must be an object`);
    const { fields } = settings;
    if (
      fields !== undefined &&
      !(Array.isArray(fields) && fields.every((f) => typeof f === "string"))
    )
      throw new Error(`calmlens: contentTypes["${uid}"].fields must be a list of field names`);
  }
  if (ageRestricted !== "show" && ageRestricted !== "hold")
    throw new Error('calmlens: config.ageRestricted must be "show" or "hold"');
  if (onError !== "show" && onError !== "hold")
    throw new Error('calmlens: config.onError must be "show" or "hold"');
};
