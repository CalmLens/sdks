// Pure Markdown, autolinking, and @mention parser (zero DOM / lit-html imports so Core.ts
// can re-export `parseRichText` and types without pulling lit-html into lightweight bundles).

/** A candidate offered by `@mention` autocomplete. */
export interface MentionCandidate {
  readonly id?: string;
  readonly handle: string;
  readonly name: string;
  readonly avatarUrl?: string;
}

/** Configuration for rendering and autocompleting `@mentions` inside Comments/Reviews. */
export interface MentionOptions {
  /** Async or sync lookup invoked when typing `@query` inside a comment textarea. */
  search?: (query: string) => MentionCandidate[] | Promise<MentionCandidate[]>;
  /** Returns a profile URL for a mention handle (must be `http:`, `https:`, `mailto:`, or relative path). */
  getUrl?: (handle: string) => string | undefined;
  /** Called when a reader clicks a mention (renders a `<button>` when no `getUrl` is returned). */
  onClick?: (handle: string) => void;
}

export type RichTextInline =
  | { type: "text"; value: string }
  | { type: "bold"; children: RichTextInline[] }
  | { type: "italic"; children: RichTextInline[] }
  | { type: "strike"; children: RichTextInline[] }
  | { type: "code"; value: string }
  | { type: "link"; label: string; href: string }
  | { type: "mention"; handle: string }
  | { type: "break" };

export type RichTextBlock =
  | { type: "paragraph"; children: RichTextInline[] }
  | { type: "blockquote"; blocks: RichTextBlock[] }
  | { type: "code"; language?: string; value: string };

const SAFE_SCHEMES = new Set(["http:", "https:", "mailto:"]);

/** Returns `url` only when it is a safe `http:`, `https:`, `mailto:`, or relative `/path` link. */
export const isSafeLinkUrl = (raw: string): string | undefined => {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return SAFE_SCHEMES.has(parsed.protocol) ? trimmed : undefined;
  } catch {
    return undefined;
  }
};

const TRAILING_PUNCT_RE = /[.,!?;:)\]]+$/;

const parseInlines = (source: string, markdown: boolean, mentions: boolean): RichTextInline[] => {
  const tokens: RichTextInline[] = [];
  let i = 0;

  const pushText = (text: string) => {
    if (!text) return;
    const last = tokens[tokens.length - 1];
    if (last && last.type === "text") last.value += text;
    else tokens.push({ type: "text", value: text });
  };

  while (i < source.length) {
    const ch = source[i]!;

    if (ch === "\n") {
      tokens.push({ type: "break" });
      i += 1;
      continue;
    }

    if (markdown) {
      if (ch === "`") {
        const end = source.indexOf("`", i + 1);
        if (end > i + 1) {
          tokens.push({ type: "code", value: source.slice(i + 1, end) });
          i = end + 1;
          continue;
        }
      }

      if (ch === "*" && source[i + 1] === "*") {
        const end = source.indexOf("**", i + 2);
        if (end > i + 2) {
          tokens.push({
            type: "bold",
            children: parseInlines(source.slice(i + 2, end), true, mentions),
          });
          i = end + 2;
          continue;
        }
      }

      if (ch === "~" && source[i + 1] === "~") {
        const end = source.indexOf("~~", i + 2);
        if (end > i + 2) {
          tokens.push({
            type: "strike",
            children: parseInlines(source.slice(i + 2, end), true, mentions),
          });
          i = end + 2;
          continue;
        }
      }

      if (ch === "*" && source[i + 1] !== " " && source[i + 1] !== "*") {
        const end = source.indexOf("*", i + 1);
        if (end > i + 1 && source[end - 1] !== " ") {
          tokens.push({
            type: "italic",
            children: parseInlines(source.slice(i + 1, end), true, mentions),
          });
          i = end + 1;
          continue;
        }
      }

      if (ch === "[") {
        const closeBracket = source.indexOf("]", i + 1);
        if (closeBracket > i + 1 && source[closeBracket + 1] === "(") {
          const closeParen = source.indexOf(")", closeBracket + 2);
          if (closeParen > closeBracket + 2) {
            const label = source.slice(i + 1, closeBracket);
            const rawUrl = source.slice(closeBracket + 2, closeParen);
            const safe = isSafeLinkUrl(rawUrl);
            if (safe) {
              tokens.push({ type: "link", label, href: safe });
            } else {
              pushText(label);
            }
            i = closeParen + 1;
            continue;
          }
        }
      }

      if (ch === "h" && (source.startsWith("https://", i) || source.startsWith("http://", i))) {
        const prev = i > 0 ? source[i - 1]! : " ";
        if (prev === " " || prev === "\t" || prev === "\n" || prev === "(" || prev === "[") {
          let end = i;
          while (end < source.length && !/\s/.test(source[end]!)) end += 1;
          const raw = source.slice(i, end);
          const stripped = raw.replace(TRAILING_PUNCT_RE, "");
          const safe = isSafeLinkUrl(stripped);
          if (safe) {
            tokens.push({ type: "link", label: stripped, href: safe });
            i += stripped.length;
            continue;
          }
        }
      }
    }

    if (mentions && ch === "@") {
      const prev = i > 0 ? source[i - 1]! : " ";
      if (prev === " " || prev === "\t" || prev === "\n" || prev === "(") {
        const match = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}/.exec(source.slice(i + 1));
        if (match) {
          tokens.push({ type: "mention", handle: match[0] });
          i += 1 + match[0].length;
          continue;
        }
      }
    }

    pushText(ch);
    i += 1;
  }

  return tokens;
};

/** Parses comment/review body text into safe structured Markdown/mention blocks. */
export const parseRichText = (
  source: string,
  options: { markdown?: boolean; mentions?: boolean } = {},
): RichTextBlock[] => {
  const markdown = options.markdown !== false;
  const mentions = options.mentions !== false;
  const normalized = source.replace(/\r\n?/g, "\n");
  if (!markdown) {
    return [{ type: "paragraph", children: parseInlines(normalized, false, mentions) }];
  }

  const lines = normalized.split("\n");
  const blocks: RichTextBlock[] = [];
  let paragraphLines: string[] = [];
  let quoteLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    blocks.push({
      type: "paragraph",
      children: parseInlines(paragraphLines.join("\n"), true, mentions),
    });
    paragraphLines = [];
  };

  const flushQuote = () => {
    if (quoteLines.length === 0) return;
    blocks.push({
      type: "blockquote",
      blocks: parseRichText(quoteLines.join("\n"), { markdown: true, mentions }),
    });
    quoteLines = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const fence = /^```([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flushParagraph();
      flushQuote();
      const codeLines: string[] = [];
      let closed = false;
      for (i += 1; i < lines.length; i += 1) {
        if (/^```\s*$/.test(lines[i]!)) {
          closed = true;
          break;
        }
        codeLines.push(lines[i]!);
      }
      if (!closed && codeLines.length === 0) {
        paragraphLines.push(line);
      } else {
        blocks.push({
          type: "code",
          ...(fence[1] ? { language: fence[1] } : {}),
          value: codeLines.join("\n"),
        });
      }
      continue;
    }

    if (line.trim() === "") {
      flushParagraph();
      flushQuote();
      continue;
    }

    if (/^>\s?/.test(line)) {
      flushParagraph();
      quoteLines.push(line.replace(/^>\s?/, ""));
      continue;
    }

    flushQuote();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushQuote();
  return blocks;
};
