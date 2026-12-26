<script lang="ts">
  // Text and media composer widget: mounts the shared composer into its element.
  import { onMount, untrack } from "svelte";
  import {
    COMPOSER_OPTION_NAMES,
    type ComposerOptions,
    type ComposerWidget,
    createComposer,
    renderComposerPreview,
  } from "../ui/composer/index.js";
  import { mergeIcons } from "../ui/Icons.js";
  import { serverTheme, styleText } from "../ui/ServerTheme.js";
  import { getCalmLensContext } from "./context.js";

  const OPTION_NAMES: ReadonlySet<string> = new Set(COMPOSER_OPTION_NAMES);

  let {
    value = $bindable(),
    class: className,
    style: styleAttr,
    onChange,
    ...rest
  }: ComposerOptions & {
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
    const raw = options as unknown as ComposerOptions;
    const composerOptions: ComposerOptions = {
      ...raw,
      value,
      projectId: raw.projectId ?? provided?.projectId,
      uploaderId: raw.uploaderId ?? provided?.uploaderId,
      token: raw.token ?? provided?.token,
      getToken: raw.getToken ?? provided?.getToken,
      tokenUrl: raw.tokenUrl ?? provided?.tokenUrl,
      baseUrl: raw.baseUrl ?? provided?.baseUrl,
      cdnBaseUrl: raw.cdnBaseUrl ?? provided?.cdnBaseUrl,
      createUploadClient: raw.createUploadClient ?? provided?.createClient,
      upload: raw.upload ?? provided?.upload,
      theme: raw.theme !== undefined ? raw.theme : provided?.theme,
      icons: mergeIcons(provided?.icons, raw.icons),
      onChange: (next) => {
        value = next;
        onChange?.(next);
      },
    };
    return { composerOptions, dom };
  });

  const { style: themeStyle, ...scheme } = untrack(() => serverTheme(partitioned.composerOptions));
  const style = $derived([styleText(themeStyle), styleAttr].filter(Boolean).join(";") || undefined);
  const preview = untrack(() => renderComposerPreview(partitioned.composerOptions));
  let root: HTMLElement | undefined = $state();
  let composer: ComposerWidget | undefined;

  export function clear() {
    composer?.clear();
  }

  export function focus() {
    composer?.focus();
  }

  export function getValue() {
    return composer?.value ?? value ?? "";
  }

  export function getFiles() {
    return composer?.files ?? [];
  }

  $effect(() => {
    const next = partitioned.composerOptions;
    if (!root) return;
    untrack(() => {
      if (composer) composer.update(next);
      else composer = createComposer(root!, next);
    });
  });
  onMount(() => () => {
    composer?.destroy();
    composer = undefined;
  });
</script>

<div {...scheme} {...partitioned.dom} bind:this={root} class={className} {style} data-cl-widget="composer">
  {@html preview}
</div>
