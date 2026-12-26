<script lang="ts">
  // Lists a site's folders and assets to choose from: mounts the shared media picker into its
  // element.
  import { onMount, untrack } from "svelte";
  import { mergeIcons } from "../ui/Icons.js";
  import {
    createMediaPicker,
    MEDIA_PICKER_OPTION_NAMES,
    type MediaPicker,
    type MediaPickerOptions,
    renderPickerPreview,
  } from "../ui/picker/index.js";
  import { serverTheme, styleText } from "../ui/ServerTheme.js";
  import { getCalmLensContext } from "./context.js";

  const OPTION_NAMES: ReadonlySet<string> = new Set(MEDIA_PICKER_OPTION_NAMES);

  let {
    class: className,
    style: styleAttr,
    ...rest
  }: MediaPickerOptions & {
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();

  const provided = getCalmLensContext();

  const partitioned = $derived.by(() => {
    const options: Record<string, unknown> = {};
    const dom: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(rest)) {
      (OPTION_NAMES.has(key) ? options : dom)[key] = entry;
    }
    const raw = options as unknown as MediaPickerOptions;
    const pickerOptions: MediaPickerOptions = {
      ...raw,
      baseUrl: raw.baseUrl ?? provided?.baseUrl,
      theme: raw.theme !== undefined ? raw.theme : provided?.theme,
      icons: mergeIcons(provided?.icons, raw.icons),
    };
    return { pickerOptions, dom };
  });

  const { style: themeStyle, ...scheme } = untrack(() => serverTheme(partitioned.pickerOptions));
  const style = $derived([styleText(themeStyle), styleAttr].filter(Boolean).join(";") || undefined);
  const preview = untrack(() => renderPickerPreview(partitioned.pickerOptions));
  let root: HTMLElement | undefined = $state();
  let picker: MediaPicker | undefined;

  export function getSelected() {
    return picker?.selected ?? [];
  }

  export function clearSelection() {
    picker?.clearSelection();
  }

  // Every change of props: the list loads again only when the site, token or filter changed.
  $effect(() => {
    const next = partitioned.pickerOptions;
    if (!root) return;
    untrack(() => {
      if (picker) picker.update(next);
      else picker = createMediaPicker(root!, next);
    });
  });
  onMount(() => () => {
    picker?.destroy();
    picker = undefined;
  });
</script>

<div {...scheme} {...partitioned.dom} bind:this={root} class={className} {style} data-cl-widget="picker">
  {@html preview}
</div>
