<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { withUploadDefaults } from "../ui/context.js";
  import { mergeIcons } from "../ui/Icons.js";
  import {
    createPhotoEditor,
    PHOTO_EDITOR_OPTION_NAMES,
    type PhotoEditorOptions,
    type PhotoEditorWidget,
    renderPhotoEditorPreview,
  } from "../ui/photos/index.js";
  import { serverTheme, styleText } from "../ui/ServerTheme.js";
  import { getCalmLensContext } from "./context.js";

  const OPTION_NAMES: ReadonlySet<string> = new Set(PHOTO_EDITOR_OPTION_NAMES);

  let props: PhotoEditorOptions & { [attribute: string]: unknown } = $props();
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
      ...(provided && withUploadDefaults(provided)),
      theme: provided?.theme,
      ...given,
      icons: mergeIcons(provided?.icons, given.icons as PhotoEditorOptions["icons"]),
    } as unknown as PhotoEditorOptions;
    return { options, attributes };
  });

  const preview = untrack(() => renderPhotoEditorPreview(parts.options));
  const { style: themeStyle, ...scheme } = untrack(() => serverTheme(parts.options));
  const style = $derived(
    [styleText(themeStyle), parts.attributes.style].filter(Boolean).join(";") || undefined,
  );
  let root: HTMLElement | undefined = $state();
  let widget: PhotoEditorWidget | undefined;

  export function openPicker() {
    widget?.openPicker();
  }

  $effect(() => {
    const { options } = parts;
    if (!root) return;
    untrack(() => {
      if (widget) widget.update(options);
      else widget = createPhotoEditor(root!, options);
    });
  });
  onMount(() => () => {
    widget?.destroy();
    widget = undefined;
  });
</script>

<div {...scheme} {...parts.attributes} {style} bind:this={root} data-cl-widget="photos">{@html preview}</div>
