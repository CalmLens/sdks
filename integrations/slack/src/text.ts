const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">" };

const unescapeEntities = (text: string) =>
  text.replace(/&(?:amp|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity);

/**
 * A message's text as people read it: Slack writes links, mentions and channels as `<…>` tokens
 * and escapes `&`, `<` and `>`.
 */
export const plainText = (text: string): string =>
  unescapeEntities(
    text.replace(/<([^<>]*)>/g, (_token, body: string) => {
      const [target = "", label] = body.split("|", 2);
      if (target.startsWith("@")) return `@${label || target.slice(1)}`;
      if (target.startsWith("#")) return `#${label || target.slice(1)}`;
      // <!here>, <!subteam^S1|@designers>, <!date^…|18 Feb>
      if (target.startsWith("!")) return label || `@${target.slice(1)}`;
      if (!label || label === target || target === `mailto:${label}`) {
        return target.replace(/^mailto:/, "");
      }
      return `${label} (${target})`;
    }),
  );
