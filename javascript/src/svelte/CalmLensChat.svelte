<script lang="ts">
  import { onMount, untrack } from "svelte";
  import {
    CHAT_OPTION_NAMES,
    type ChatOptions,
    type ChatWidget,
    createChat,
    renderChatPreview,
  } from "../ui/chat/index.js";
  import { mergeIcons } from "../ui/Icons.js";
  import { serverTheme, styleText } from "../ui/ServerTheme.js";
  import { getCalmLensContext } from "./context.js";

  const OPTION_NAMES: ReadonlySet<string> = new Set(CHAT_OPTION_NAMES);

  let props: ChatOptions & { [attribute: string]: unknown } = $props();
  const provided = getCalmLensContext();

  const parts = $derived.by(() => {
    const given: Record<string, unknown> = {};
    const attributes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      if (!OPTION_NAMES.has(key)) attributes[key] = value;
      // A list in `$state` changes in place, and the widget compares it with what it had.
      else if (value !== undefined) given[key] = Array.isArray(value) ? [...value] : value;
    }
    const options = {
      theme: provided?.theme,
      ...given,
      icons: mergeIcons(provided?.icons, given.icons as ChatOptions["icons"]),
    } as unknown as ChatOptions;
    return { options, attributes };
  });

  const preview = untrack(() => renderChatPreview(parts.options));
  const { style: themeStyle, ...scheme } = untrack(() => serverTheme(parts.options));
  const style = $derived(
    [styleText(themeStyle), parts.attributes.style].filter(Boolean).join(";") || undefined,
  );
  let root: HTMLElement | undefined = $state();
  let widget: ChatWidget | undefined;

  export function focus() {
    widget?.focus();
  }

  export function scrollToEnd() {
    widget?.scrollToEnd();
  }

  $effect(() => {
    const { options } = parts;
    if (!root) return;
    untrack(() => {
      if (widget) widget.update(options);
      else widget = createChat(root!, options);
    });
  });
  onMount(() => () => {
    widget?.destroy();
    widget = undefined;
  });
</script>

<div {...scheme} {...parts.attributes} {style} bind:this={root} data-cl-widget="chat">{@html preview}</div>
