<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { mergeIcons } from "../ui/Icons.js";
  import {
    createReportDialog,
    REPORT_DIALOG_OPTION_NAMES,
    type ReportDialogOptions,
    type ReportDialogWidget,
    renderReportDialogPreview,
  } from "../ui/report/index.js";
  import { serverTheme, styleText } from "../ui/ServerTheme.js";
  import { getCalmLensContext } from "./context.js";

  const OPTION_NAMES: ReadonlySet<string> = new Set(REPORT_DIALOG_OPTION_NAMES);

  let props: ReportDialogOptions & { [attribute: string]: unknown } = $props();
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
      icons: mergeIcons(provided?.icons, given.icons as ReportDialogOptions["icons"]),
    } as unknown as ReportDialogOptions;
    return { options, attributes };
  });

  const preview = untrack(() => renderReportDialogPreview(parts.options));
  const { style: themeStyle, ...scheme } = untrack(() => serverTheme(parts.options));
  const style = $derived(
    [styleText(themeStyle), parts.attributes.style].filter(Boolean).join(";") || undefined,
  );
  let root: HTMLElement | undefined = $state();
  let widget: ReportDialogWidget | undefined;

  export function show(subject: unknown = undefined) {
    widget?.show(subject);
  }

  export function close() {
    widget?.close();
  }

  $effect(() => {
    const { options } = parts;
    if (!root) return;
    untrack(() => {
      if (widget) widget.update(options);
      else widget = createReportDialog(root!, options);
    });
  });
  onMount(() => () => {
    widget?.destroy();
    widget = undefined;
  });
</script>

<div {...scheme} {...parts.attributes} {style} bind:this={root} data-cl-widget="report">{@html preview}</div>
