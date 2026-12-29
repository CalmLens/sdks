import { FILE_ASSET_TYPES, isFileType } from "../contract/FileTypes.js";
import type {
  CalmLensServerClient,
  Lens,
  MetadataFieldsResource,
  Policy,
  ProjectSettingsResource,
  Uploader,
  UploaderDefinition,
} from "../server";
import { PLAIN, type Style } from "./style";

// `calmlens plan` and `calmlens apply`: one declarative file per project lists its policies (with
// the project's assignment), uploaders, lenses, metadata fields and settings, by name. A
// section the file leaves out isn't managed. `apply` sends every change with the revision it read,
// so a change made in the meantime (in the portal or by another deploy) is refused, never
// overwritten. `--prune` also deletes uploaders, lenses and metadata fields the file doesn't list;
// policies belong to the whole organisation, so they are never deleted.

type JsonObject = { [key: string]: unknown };

export interface PolicyDefinition {
  description?: string;
  /** Create the policy as a copy of this built-in preset. */
  presetId?: string;
  /** The complete settings, defining every category. */
  settings?: JsonObject;
}

export type UploaderConfig = Omit<UploaderDefinition, "key" | "revision" | "policyId"> & {
  /** The name of one of the file's or organisation's policies; left out uses the project's. */
  policy?: string;
};

export interface LensConfig {
  name: string;
  description?: string | null;
  type?: Lens["type"];
  active?: boolean;
  /** Renders each image as soon as it's uploaded and allowed. Left out, the project's setting stays. */
  renderOnUpload?: boolean;
  transform?: Lens["transform"];
}

type MetadataField = MetadataFieldsResource["fields"][number];
export type MetadataFieldConfig = Omit<MetadataField, "id">;

export interface ConfigurationFile {
  $schema?: string;
  /** The project's name: commands here use it, and `calmlens apply` creates it if there's none. */
  project?: string;
  /** The project's ID, for when several share a name. */
  projectId?: string;
  /** The organisation's policies this project uses, by name. */
  policies?: Record<string, PolicyDefinition>;
  /** The name of the policy the project moderates with. */
  policy?: string;
  uploaders?: Record<string, UploaderConfig>;
  lenses?: Record<string, LensConfig>;
  metadataFields?: Record<string, MetadataFieldConfig>;
  /** The settings to manage; settings the file leaves out keep their values. */
  settings?: Partial<ProjectSettingsResource["settings"]>;
}

export class ConfigurationError extends Error {}

const SECTIONS = [
  "project",
  "projectId",
  "policies",
  "policy",
  "uploaders",
  "lenses",
  "metadataFields",
  "settings",
];

/** The longest project name CalmLens takes. */
const PROJECT_NAME_LENGTH = 100;

/** A lens's identifier, as its CDN URLs name it after `@`. */
const LENS_IDENTIFIER = /^[a-z0-9-]{1,50}$/;

const METADATA_FIELD_ICONS = ["tag", "hash", "user", "folder", "layers", "photo", "link"] as const;

type ProjectSettings = ProjectSettingsResource["settings"];
type ProcessingOptions = NonNullable<UploaderConfig["processingOptions"]>;
type ProcessingFeatures = NonNullable<ProcessingOptions["features"]>;

const POLICY_KEYS = Object.keys({
  description: true,
  presetId: true,
  settings: true,
} satisfies Record<keyof PolicyDefinition, true>);

const UPLOADER_KEYS = Object.keys({
  name: true,
  access: true,
  enabled: true,
  allowedContentTypes: true,
  maxSizeInBytes: true,
  byType: true,
  folderId: true,
  policy: true,
  visibility: true,
  processingOptions: true,
  revealDecision: true,
  allowOverwrite: true,
  dailyUploadLimit: true,
} satisfies Record<keyof UploaderConfig, true>);

const TYPE_SETTINGS_KEYS = Object.keys({
  maxSizeInBytes: true,
} satisfies Record<keyof NonNullable<UploaderConfig["byType"]>[string], true>);

const PROCESSING_OPTIONS_KEYS = Object.keys({
  retainContent: true,
  storeSensitiveMetadata: true,
  detectRepeats: true,
  features: true,
} satisfies Record<keyof ProcessingOptions, true>);

const PROCESSING_FEATURES_KEYS = Object.keys({
  ocr: true,
  personDetection: true,
  faceDetection: true,
  linkDetection: true,
  aiGeneratedDetection: true,
  streaming: true,
  autoTagging: true,
} satisfies Record<keyof ProcessingFeatures, true>);

const PROCESSING_FEATURE_KEYS: Record<keyof ProcessingFeatures, readonly string[]> = {
  ocr: Object.keys({ enabled: true } satisfies Record<
    keyof NonNullable<ProcessingFeatures["ocr"]>,
    true
  >),
  personDetection: Object.keys({ enabled: true } satisfies Record<
    keyof NonNullable<ProcessingFeatures["personDetection"]>,
    true
  >),
  faceDetection: Object.keys({ enabled: true, ageEstimation: true, require: true } satisfies Record<
    keyof NonNullable<ProcessingFeatures["faceDetection"]>,
    true
  >),
  linkDetection: Object.keys({ enabled: true } satisfies Record<
    keyof NonNullable<ProcessingFeatures["linkDetection"]>,
    true
  >),
  aiGeneratedDetection: Object.keys({ enabled: true } satisfies Record<
    keyof NonNullable<ProcessingFeatures["aiGeneratedDetection"]>,
    true
  >),
  streaming: Object.keys({ enabled: true, maxResolution: true } satisfies Record<
    keyof NonNullable<ProcessingFeatures["streaming"]>,
    true
  >),
  autoTagging: Object.keys({ enabled: true } satisfies Record<
    keyof NonNullable<ProcessingFeatures["autoTagging"]>,
    true
  >),
};

const LENS_KEYS = Object.keys({
  name: true,
  description: true,
  type: true,
  active: true,
  renderOnUpload: true,
  transform: true,
} satisfies Record<keyof LensConfig, true>);

const METADATA_FIELD_KEYS = Object.keys({
  title: true,
  description: true,
  type: true,
  allowedValues: true,
  icon: true,
  color: true,
} satisfies Record<keyof MetadataFieldConfig, true>);

const SETTINGS_KEYS = Object.keys({
  retainContent: true,
  blockUnmoderatedAssets: true,
  trashRetentionDays: true,
  storeSensitiveMetadata: true,
  streamingEnabled: true,
  streamingMaxResolution: true,
  autoTaggingEnabled: true,
  aiMediaSearchEnabled: true,
  remoteUrlRule: true,
  humanReview: true,
  authorRules: true,
  authorSignals: true,
  origins: true,
  defaultFolderId: true,
  humanCheck: true,
  nativeApps: true,
  allowUploadsFromAnyOrigin: true,
  discussions: true,
  theme: true,
} satisfies Record<keyof ProjectSettings, true>);

const REMOTE_URL_RULE_KEYS = Object.keys({
  mode: true,
  domains: true,
} satisfies Record<keyof NonNullable<ProjectSettings["remoteUrlRule"]>, true>);

const HUMAN_REVIEW_KEYS = Object.keys({
  allowedSamplePercent: true,
  restrictedSamplePercent: true,
  uncertaintyMarginPercent: true,
  reviewMissingEvidence: true,
} satisfies Record<keyof ProjectSettings["humanReview"], true>);

const AUTHOR_RULES_KEYS = Object.keys({
  enabled: true,
  strikes: true,
  windowDays: true,
  status: true,
  durationDays: true,
} satisfies Record<keyof ProjectSettings["authorRules"], true>);

const AUTHOR_SIGNALS_KEYS = Object.keys({
  velocity: true,
  repetition: true,
} satisfies Record<keyof ProjectSettings["authorSignals"], true>);

const AUTHOR_SIGNAL_VELOCITY_KEYS = Object.keys({
  effect: true,
  durationDays: true,
  enabled: true,
  uploads: true,
  windowMinutes: true,
} satisfies Record<keyof ProjectSettings["authorSignals"]["velocity"], true>);

const AUTHOR_SIGNAL_REPETITION_KEYS = Object.keys({
  effect: true,
  durationDays: true,
  enabled: true,
  copies: true,
  windowHours: true,
  acrossAuthors: true,
} satisfies Record<keyof ProjectSettings["authorSignals"]["repetition"], true>);

const DISCUSSIONS_KEYS = Object.keys({
  enabled: true,
  signIn: true,
  premoderation: true,
  newAuthorPosts: true,
  sort: true,
  reactions: true,
  replyEmails: true,
  avatarUploads: true,
  attachments: true,
  closeAfterDays: true,
  branding: true,
} satisfies Record<keyof ProjectSettings["discussions"], true>);

const DISCUSSIONS_SIGN_IN_KEYS = Object.keys({
  sso: true,
  email: true,
} satisfies Record<keyof ProjectSettings["discussions"]["signIn"], true>);

const THEME_KEYS = Object.keys({
  colorScheme: true,
  light: true,
  dark: true,
  radius: true,
  fontFamily: true,
} satisfies Record<keyof ProjectSettings["theme"], true>);

const THEME_PALETTE_KEYS = Object.keys({
  primary: true,
  surface: true,
} satisfies Record<keyof ProjectSettings["theme"]["light"], true>);

const validateAllowedKeys = (
  subject: string,
  value: unknown,
  allowed: readonly string[],
  prefix = "",
): void => {
  if (!isObject(value)) return;
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!allowedSet.has(key)) {
      throw new ConfigurationError(
        `${prefix}${subject} has an unknown property "${key}". Use ${allowed.join(", ")}.`,
      );
    }
  }
};

const validateConfiguration = (config: ConfigurationFile, prefix = ""): void => {
  for (const [name, policy] of Object.entries(config.policies ?? {})) {
    validateAllowedKeys(`policy "${name}"`, policy, POLICY_KEYS, prefix);
    if (!policy.presetId && !policy.settings)
      throw new ConfigurationError(
        `${prefix}policy "${name}" needs "presetId", "settings" or both.`,
      );
  }
  for (const [name, uploader] of Object.entries(config.uploaders ?? {})) {
    validateAllowedKeys(`uploader "${name}"`, uploader, UPLOADER_KEYS, prefix);
    if (isObject(uploader.byType)) {
      for (const [type, settings] of Object.entries(uploader.byType)) {
        if (!isFileType(type.toLowerCase()))
          throw new ConfigurationError(
            `${prefix}uploader "${name}" byType has an unknown file type "${type}". Use ${FILE_ASSET_TYPES.join(", ")}, a MIME type such as video/mp4, or an extension such as .pdf.`,
          );
        validateAllowedKeys(
          `uploader "${name}" byType.${type}`,
          settings,
          TYPE_SETTINGS_KEYS,
          prefix,
        );
      }
    }
    if (isObject(uploader.processingOptions)) {
      validateAllowedKeys(
        `uploader "${name}" processingOptions`,
        uploader.processingOptions,
        PROCESSING_OPTIONS_KEYS,
        prefix,
      );
      if (isObject(uploader.processingOptions.features)) {
        validateAllowedKeys(
          `uploader "${name}" processingOptions.features`,
          uploader.processingOptions.features,
          PROCESSING_FEATURES_KEYS,
          prefix,
        );
        for (const [feature, featureConfig] of Object.entries(
          uploader.processingOptions.features,
        )) {
          const allowed = PROCESSING_FEATURE_KEYS[feature as keyof ProcessingFeatures];
          if (allowed) {
            validateAllowedKeys(
              `uploader "${name}" processingOptions.features.${feature}`,
              featureConfig,
              allowed,
              prefix,
            );
          }
        }
      }
    }
  }
  for (const [name, lens] of Object.entries(config.lenses ?? {})) {
    if (!LENS_IDENTIFIER.test(name))
      throw new ConfigurationError(
        `${prefix}lens "${name}" needs an identifier of lowercase letters, numbers and hyphens, at most 50 characters${/^[a-z0-9_-]{1,50}$/.test(name) ? `, such as "${name.replaceAll("_", "-")}"` : ""}.`,
      );
    validateAllowedKeys(`lens "${name}"`, lens, LENS_KEYS, prefix);
  }
  for (const [name, field] of Object.entries(config.metadataFields ?? {})) {
    validateAllowedKeys(`metadata field "${name}"`, field, METADATA_FIELD_KEYS, prefix);
    const missing = (["title", "type"] as const).filter((key) => {
      const value = (field as Record<string, unknown>)[key];
      return typeof value !== "string" || !value.trim();
    });
    if (missing.length) {
      throw new ConfigurationError(
        `${prefix}metadata field "${name}" is missing required ${missing.length === 1 ? "property" : "properties"}: ${missing.map((key) => `"${key}"`).join(", ")}.`,
      );
    }
    validateMetadataFieldIcon(name, (field as Record<string, unknown>).icon, prefix);
  }
  if (config.settings) {
    validateAllowedKeys("settings", config.settings, SETTINGS_KEYS, prefix);
    validateAllowedKeys(
      "settings.remoteUrlRule",
      config.settings.remoteUrlRule,
      REMOTE_URL_RULE_KEYS,
      prefix,
    );
    validateAllowedKeys(
      "settings.humanReview",
      config.settings.humanReview,
      HUMAN_REVIEW_KEYS,
      prefix,
    );
    validateAllowedKeys(
      "settings.authorRules",
      config.settings.authorRules,
      AUTHOR_RULES_KEYS,
      prefix,
    );
    if (isObject(config.settings.authorSignals)) {
      validateAllowedKeys(
        "settings.authorSignals",
        config.settings.authorSignals,
        AUTHOR_SIGNALS_KEYS,
        prefix,
      );
      validateAllowedKeys(
        "settings.authorSignals.velocity",
        config.settings.authorSignals.velocity,
        AUTHOR_SIGNAL_VELOCITY_KEYS,
        prefix,
      );
      validateAllowedKeys(
        "settings.authorSignals.repetition",
        config.settings.authorSignals.repetition,
        AUTHOR_SIGNAL_REPETITION_KEYS,
        prefix,
      );
    }
    if (isObject(config.settings.discussions)) {
      validateAllowedKeys(
        "settings.discussions",
        config.settings.discussions,
        DISCUSSIONS_KEYS,
        prefix,
      );
      validateAllowedKeys(
        "settings.discussions.signIn",
        config.settings.discussions.signIn,
        DISCUSSIONS_SIGN_IN_KEYS,
        prefix,
      );
    }
    if (isObject(config.settings.theme)) {
      validateAllowedKeys("settings.theme", config.settings.theme, THEME_KEYS, prefix);
      validateAllowedKeys(
        "settings.theme.light",
        config.settings.theme.light,
        THEME_PALETTE_KEYS,
        prefix,
      );
      validateAllowedKeys(
        "settings.theme.dark",
        config.settings.theme.dark,
        THEME_PALETTE_KEYS,
        prefix,
      );
    }
  }
};

const validateMetadataFieldIcon = (name: string, icon: unknown, prefix = ""): void => {
  if (icon === undefined) return;
  if (typeof icon !== "string" || !(METADATA_FIELD_ICONS as readonly string[]).includes(icon)) {
    throw new ConfigurationError(
      `${prefix}metadata field "${name}" has an invalid icon ${JSON.stringify(icon)}. Use ${METADATA_FIELD_ICONS.join(", ")}.`,
    );
  }
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Reads a configuration file's JSON, checking its shape; the API checks the values. */
export const parseConfiguration = (
  text: string,
  source = "calmlens.config.json",
): ConfigurationFile => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new ConfigurationError(`${source} isn't valid JSON: ${(error as Error).message}`);
  }
  if (!isObject(value)) throw new ConfigurationError(`${source} must hold a JSON object.`);
  for (const key of Object.keys(value))
    if (key !== "$schema" && !SECTIONS.includes(key))
      throw new ConfigurationError(
        `${source} has an unknown section "${key}". Use ${SECTIONS.join(", ")}.`,
      );
  for (const section of ["policies", "uploaders", "lenses", "metadataFields", "settings"]) {
    if (value[section] === undefined) continue;
    if (!isObject(value[section]))
      throw new ConfigurationError(`${source}: "${section}" must be an object.`);
    if (section === "settings") continue;
    for (const [name, item] of Object.entries(value[section]))
      if (!isObject(item))
        throw new ConfigurationError(`${source}: ${section} "${name}" must be an object.`);
  }
  if (value.project !== undefined) {
    const name = typeof value.project === "string" ? value.project.trim() : "";
    if (!name || name.length > PROJECT_NAME_LENGTH)
      throw new ConfigurationError(
        `${source}: "project" must be the project's name, up to ${PROJECT_NAME_LENGTH} characters.`,
      );
    value.project = name;
  }
  if (value.projectId !== undefined) {
    const id = typeof value.projectId === "string" ? value.projectId.trim() : "";
    if (!/^proj_\w+$/.test(id))
      throw new ConfigurationError(`${source}: "projectId" must be a project ID, such as proj_….`);
    value.projectId = id;
  }
  if (value.policy !== undefined && typeof value.policy !== "string")
    throw new ConfigurationError(`${source}: "policy" must be a policy name.`);
  const config = value as ConfigurationFile;
  validateConfiguration(config, `${source}: `);
  return config;
};

/**
 * The parts of the project's configuration the file manages, as CalmLens holds them, with the
 * revisions read. Only those are read, so a key needs access only to what its file lists.
 */
export interface ConfigurationState {
  policies: Policy[];
  assignedPolicy?: Policy;
  uploaders: Uploader[];
  lenses: Lens[];
  metadataFields: MetadataFieldsResource["fields"];
  settings?: ProjectSettingsResource["settings"];
  /** The revision settings and metadata fields share, when either is managed. */
  settingsRevision?: number;
}

const collect = async <T>(items: AsyncIterable<T>) => {
  const all: T[] = [];
  for await (const item of items) all.push(item);
  return all;
};

/** Reads what the file manages. */
export const readConfigurationState = async (
  client: CalmLensServerClient,
  config: ConfigurationFile,
): Promise<ConfigurationState> => {
  const uploadersNamePolicies = Object.values(config.uploaders ?? {}).some(
    (uploader) => uploader.policy !== undefined,
  );
  const [policies, assignedPolicy, uploaders, lenses, metadataFields, settings] = await Promise.all(
    [
      config.policies || config.policy !== undefined || uploadersNamePolicies
        ? collect(client.policies.list())
        : [],
      config.policy !== undefined ? client.policies.retrieveAssigned() : undefined,
      config.uploaders ? collect(client.uploaders.list()) : [],
      config.lenses ? collect(client.lenses.list()) : [],
      config.metadataFields ? client.metadataFields.list() : undefined,
      config.settings ? client.projects.retrieveSettings() : undefined,
    ],
  );
  return {
    policies,
    assignedPolicy,
    uploaders,
    lenses,
    metadataFields: metadataFields?.fields ?? [],
    settings: settings?.settings,
    settingsRevision: settings?.revision ?? metadataFields?.revision,
  };
};

/** JSON with object keys sorted, so equal values compare equal whatever their key order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value ?? null, (_key, item) =>
    isObject(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

export type ChangeKind =
  "project" | "policy" | "assignment" | "metadataField" | "settings" | "lens" | "uploader";

export interface Change {
  kind: ChangeKind;
  action: "create" | "update" | "delete";
  /** The key, identifier, ID or name the file uses. */
  name: string;
  /** The fields that change, for an update. */
  fields?: string[];
}

export interface ConfigurationPlan {
  changes: Change[];
  unchanged: number;
}

const LABELS: Record<ChangeKind, string> = {
  project: "project",
  policy: "policy",
  assignment: "project policy",
  metadataField: "metadata field",
  settings: "project settings",
  lens: "lens",
  uploader: "uploader",
};

/** The settings by type as the API stores them: types with none dropped, and none at all null. */
const byTypeValues = (byType: UploaderDefinition["byType"]) => {
  const entries = Object.entries(byType ?? {}).filter(([, settings]) =>
    Object.values(settings ?? {}).some((value) => value !== undefined),
  );
  return entries.length ? Object.fromEntries(entries) : null;
};

/** The stored values an uploader definition sets, with the API's defaults (toUploaderValues). */
const uploaderValues = (definition: Omit<UploaderDefinition, "revision">) => {
  const list = (value: string[] | null | undefined) => (value?.length ? [...new Set(value)] : null);
  return {
    key: definition.key,
    name: definition.name,
    access: definition.access ?? "token",
    enabled: definition.enabled ?? true,
    allowedContentTypes: list(definition.allowedContentTypes),
    maxSizeInBytes: definition.maxSizeInBytes ?? null,
    byType: byTypeValues(definition.byType),
    folderId: definition.folderId ?? null,
    policyId: definition.policyId ?? null,
    visibility: definition.visibility ?? "private",
    processingOptions: definition.processingOptions ?? null,
    revealDecision: definition.revealDecision ?? false,
    allowOverwrite: definition.allowOverwrite ?? false,
    dailyUploadLimit: definition.dailyUploadLimit ?? null,
  };
};

const lensValues = (identifier: string, lens: LensConfig) => ({
  identifier,
  name: lens.name,
  description: lens.description ?? null,
  type: lens.type ?? "image",
  active: lens.active ?? true,
  ...(lens.renderOnUpload !== undefined && { renderOnUpload: lens.renderOnUpload }),
  transform: lens.transform ?? null,
});

const changedFields = (desired: Record<string, unknown>, current: object) =>
  Object.keys(desired).filter(
    (key) => !same(desired[key], (current as Record<string, unknown>)[key]),
  );

/** The organisation's policy with this name; names must be unambiguous. */
const policyNamed = (state: ConfigurationState, name: string) => {
  const matches = state.policies.filter((policy) => policy.name === name);
  if (matches.length > 1)
    throw new ConfigurationError(
      `The organisation has ${matches.length} policies named "${name}". Rename all but one in the portal.`,
    );
  return matches[0];
};

/** Compares the file with the project, section by section. */
export const planConfiguration = (
  config: ConfigurationFile,
  state: ConfigurationState,
  options: { prune?: boolean } = {},
): ConfigurationPlan => {
  validateConfiguration(config);
  const changes: Change[] = [];
  let unchanged = 0;
  const update = (kind: ChangeKind, name: string, fields: string[]) => {
    if (fields.length) changes.push({ kind, action: "update", name, fields });
    else unchanged++;
  };
  const knownPolicy = (name: string) => {
    if (!config.policies?.[name] && !policyNamed(state, name))
      throw new ConfigurationError(
        `No policy is named "${name}": add it under "policies" or create it in the portal.`,
      );
  };
  /** Deletes for `--prune`: what CalmLens holds that the file's section doesn't list. */
  const prune = (kind: ChangeKind, held: string[], listed: object) => {
    if (options.prune)
      for (const name of held)
        if (!(name in listed)) changes.push({ kind, action: "delete", name });
  };

  for (const [name, definition] of Object.entries(config.policies ?? {})) {
    const existing = policyNamed(state, name);
    if (!existing) changes.push({ kind: "policy", action: "create", name });
    else
      update("policy", name, [
        ...(definition.description !== undefined && definition.description !== existing.description
          ? ["description"]
          : []),
        ...(definition.settings && !same(definition.settings, existing.settings)
          ? ["settings"]
          : []),
      ]);
  }

  if (config.policy !== undefined) {
    knownPolicy(config.policy);
    if (policyNamed(state, config.policy)?.id === state.assignedPolicy?.id) unchanged++;
    else changes.push({ kind: "assignment", action: "update", name: config.policy });
  }

  if (config.metadataFields) {
    const current = new Map(state.metadataFields.map((field) => [field.id, field]));
    for (const [id, field] of Object.entries(config.metadataFields)) {
      const existing = current.get(id);
      if (!existing) changes.push({ kind: "metadataField", action: "create", name: id });
      else update("metadataField", id, changedFields({ id, ...field }, existing));
    }
    prune("metadataField", [...current.keys()], config.metadataFields);
  }

  if (config.settings)
    update("settings", "settings", changedFields(config.settings, state.settings ?? {}));

  if (config.lenses) {
    const current = new Map(state.lenses.map((lens) => [lens.identifier, lens]));
    for (const [identifier, lens] of Object.entries(config.lenses)) {
      const existing = current.get(identifier);
      if (!existing) changes.push({ kind: "lens", action: "create", name: identifier });
      else update("lens", identifier, changedFields(lensValues(identifier, lens), existing));
    }
    prune("lens", [...current.keys()], config.lenses);
  }

  if (config.uploaders) {
    const current = new Map(state.uploaders.map((uploader) => [uploader.key, uploader]));
    for (const [key, { policy, ...uploader }] of Object.entries(config.uploaders)) {
      if (policy !== undefined) knownPolicy(policy);
      const existing = current.get(key);
      if (!existing) {
        changes.push({ kind: "uploader", action: "create", name: key });
        continue;
      }
      // A policy the file creates has no ID yet, so it differs from any stored one.
      const policyId = policy === undefined ? null : (policyNamed(state, policy)?.id ?? policy);
      update(
        "uploader",
        key,
        changedFields(uploaderValues({ ...uploader, key, policyId }), existing).map((field) =>
          field === "policyId" ? "policy" : field,
        ),
      );
    }
    prune("uploader", [...current.keys()], config.uploaders);
  }

  return { changes, unchanged };
};

/** The plan before the file's project is signed in to: nothing else can be compared yet. */
export const newProjectPlan = (project: string): ConfigurationPlan => ({
  changes: [{ kind: "project", action: "create", name: project }],
  unchanged: 0,
});

/** The plan as `calmlens plan` prints it. */
export const formatPlan = (plan: ConfigurationPlan, style: Style = PLAIN): string => {
  const items = (count: number) => `${count} item${count === 1 ? "" : "s"}`;
  if (!plan.changes.length) {
    const verb = plan.unchanged === 1 ? "matches" : "match";
    return `No changes: ${items(plan.unchanged)} already ${verb} the file.\n`;
  }
  const symbol = { create: "+", update: "~", delete: "-" } as const;
  const color = { create: style.green, update: style.yellow, delete: style.red } as const;
  const lines = plan.changes.map((change) => {
    const subject =
      change.kind === "settings" ? LABELS.settings : `${LABELS[change.kind]} "${change.name}"`;
    const fields = change.fields?.length ? ` (${change.fields.join(", ")})` : "";
    return `  ${color[change.action](symbol[change.action])} ${subject}${style.dim(fields)}`;
  });
  const count = (action: Change["action"]) =>
    plan.changes.filter((change) => change.action === action).length;
  const total = (action: Change["action"]) => {
    const text = `${count(action)} to ${action}`;
    return count(action) ? color[action](text) : text;
  };
  return `${lines.join("\n")}\n\n${total("create")}, ${total("update")}, ${total("delete")}, ${plan.unchanged} unchanged.\n`;
};

/**
 * Makes the plan's changes, each with the revision read in `state`, so anything changed since it
 * was read is refused. Policies come first, so the project and uploaders can name new ones.
 */
export const applyConfiguration = async (
  client: CalmLensServerClient,
  config: ConfigurationFile,
  state: ConfigurationState,
  plan: ConfigurationPlan,
  log: (line: string) => void = () => {},
): Promise<void> => {
  const changes = (kind: ChangeKind, deletes = false) =>
    plan.changes.filter(
      (change) => change.kind === kind && (change.action === "delete") === deletes,
    );
  const plural = (count: number, noun: string, many = `${noun}s`) =>
    `${count} ${count === 1 ? noun : many}`;
  const policyIds = new Map(state.policies.map((policy) => [policy.name, policy.id]));
  const policyIdOf = (name: string) => policyIds.get(name)!;

  for (const change of changes("policy")) {
    const { presetId, settings, description } = config.policies![change.name]!;
    const existing = state.policies.find((policy) => policy.name === change.name);
    if (existing) {
      await client.policies.update({
        policyId: existing.id,
        revision: existing.revision,
        ...(description !== undefined && { description }),
        ...(settings && { settings: settings as never }),
      });
      log(`Updated policy "${change.name}".`);
      continue;
    }
    const created = await client.policies.create({
      name: change.name,
      ...(description !== undefined && { description }),
      ...(presetId ? { presetId: presetId as never } : { settings: settings as never }),
    });
    policyIds.set(change.name, created.id);
    // A copy of a preset starts from the preset's settings, which the file's then replace.
    if (presetId && settings)
      await client.policies.update({
        policyId: created.id,
        revision: created.revision,
        settings: settings as never,
      });
    log(`Created policy "${change.name}".`);
  }

  // Metadata fields and settings share one revision: each change sends the one it last saw.
  let revision = state.settingsRevision;
  const fields = changes("metadataField");
  if (fields.length) {
    ({ revision } = await client.metadataFields.ensure({
      revision,
      fields: fields.map((change) => ({
        id: change.name,
        ...config.metadataFields![change.name]!,
      })),
    }));
    log(`Saved ${plural(fields.length, "metadata field")}.`);
  }
  for (const change of changes("metadataField", true)) {
    await client.metadataFields.delete({ fieldId: change.name, revision });
    ({ revision } = await client.metadataFields.list());
    log(`Deleted metadata field "${change.name}".`);
  }

  if (changes("settings").length) {
    await client.projects.updateSettings({
      revision,
      settings: config.settings as never,
    });
    log("Saved the project settings.");
  }

  // After the settings: assigning a policy also moves the revision they share.
  for (const change of changes("assignment")) {
    await client.policies.assign({ policyId: policyIdOf(change.name) });
    log(`The project now moderates with policy "${change.name}".`);
  }

  const lenses = changes("lens");
  if (lenses.length) {
    await client.lenses.ensure({
      lenses: lenses.map((change) => lensValues(change.name, config.lenses![change.name]!)),
    });
    log(`Saved ${plural(lenses.length, "lens", "lenses")}.`);
  }
  for (const change of changes("lens", true)) {
    const lens = state.lenses.find((candidate) => candidate.identifier === change.name)!;
    await client.lenses.delete({ lensId: lens.id });
    log(`Deleted lens "${change.name}".`);
  }

  const uploaders = changes("uploader");
  if (uploaders.length) {
    await client.uploaders.ensure({
      uploaders: uploaders.map((change) => {
        const { policy, ...uploader } = config.uploaders![change.name]!;
        const existing = state.uploaders.find((candidate) => candidate.key === change.name);
        return {
          ...uploader,
          key: change.name,
          revision: existing?.revision ?? 0,
          policyId: policy === undefined ? null : policyIdOf(policy),
        };
      }),
    });
    log(`Saved ${plural(uploaders.length, "uploader")}.`);
  }
  for (const change of changes("uploader", true)) {
    const uploader = state.uploaders.find((candidate) => candidate.key === change.name)!;
    await client.uploaders.delete({ uploaderId: uploader.id });
    log(`Deleted uploader "${change.name}".`);
  }
};
