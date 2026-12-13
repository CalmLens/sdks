/** A Strapi attribute definition, as `strapi.contentType(uid).attributes` and components hold them. */
export interface Attribute {
  type: string;
  /** For `component` attributes. */
  component?: string;
  repeatable?: boolean;
  /** For `dynamiczone` attributes. */
  components?: string[];
  /** For `media` attributes. */
  multiple?: boolean;
}

export type Attributes = Record<string, Attribute>;

/** Finds a component's attributes by its UID, such as `shared.seo`. */
export type ComponentAttributes = (uid: string) => Attributes | undefined;

/** Attribute types whose values are text people write and read. */
const TEXT_TYPES = new Set(["string", "text", "richtext"]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/**
 * The text of a Blocks field: each block's inline text, with blocks on their own lines. Link
 * URLs and image alternative text and captions count, since readers see them.
 */
export const blocksText = (blocks: unknown): string => {
  const lines: string[] = [];
  const inline = (node: unknown): string => {
    if (!isObject(node)) return "";
    if (node.type === "text" && typeof node.text === "string") return node.text;
    const children = Array.isArray(node.children) ? node.children.map(inline).join("") : "";
    if (node.type === "link" && typeof node.url === "string") return `${children} (${node.url})`;
    return children;
  };
  const block = (node: unknown) => {
    if (!isObject(node)) return;
    if (node.type === "image" && isObject(node.image)) {
      for (const text of [node.image.alternativeText, node.image.caption])
        if (typeof text === "string" && text.trim()) lines.push(text);
      return;
    }
    if (node.type === "list" && Array.isArray(node.children)) {
      for (const item of node.children) block(item);
      return;
    }
    const text = inline(node);
    if (text.trim()) lines.push(text);
  };
  if (Array.isArray(blocks)) for (const node of blocks) block(node);
  return lines.join("\n");
};

export interface ExtractOptions {
  /** Only these top-level fields; every text field when unset. */
  fields?: readonly string[];
  components: ComponentAttributes;
}

/**
 * The readable text of an entry: its string, text, rich text (Markdown) and Blocks fields, and
 * those inside components and dynamic zones, each on its own line in attribute order. Values the
 * data leaves out are skipped, so a partial update gives only the text it changes.
 */
export const extractText = (
  attributes: Attributes,
  data: Record<string, unknown>,
  options: ExtractOptions,
): string => {
  const lines: string[] = [];
  const visit = (
    attrs: Attributes,
    values: Record<string, unknown>,
    fields?: readonly string[],
  ) => {
    for (const [name, attribute] of Object.entries(attrs)) {
      if (fields && !fields.includes(name)) continue;
      const value = values[name];
      if (value === undefined || value === null) continue;
      if (TEXT_TYPES.has(attribute.type)) {
        if (typeof value === "string" && value.trim()) lines.push(value);
      } else if (attribute.type === "blocks") {
        const text = blocksText(value);
        if (text) lines.push(text);
      } else if (attribute.type === "component" && attribute.component) {
        const component = options.components(attribute.component);
        if (!component) continue;
        for (const item of Array.isArray(value) ? value : [value])
          if (isObject(item)) visit(component, item);
      } else if (attribute.type === "dynamiczone" && Array.isArray(value)) {
        for (const item of value) {
          if (!isObject(item) || typeof item.__component !== "string") continue;
          const component = options.components(item.__component);
          if (component) visit(component, item);
        }
      }
    }
  };
  visit(attributes, data, options.fields);
  return lines.join("\n");
};
