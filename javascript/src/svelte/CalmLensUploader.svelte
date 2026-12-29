<script lang="ts">
  import { onMount, untrack } from "svelte";
  import {
    closeUploaderDialog,
    createUploadController,
    describeUploader,
    describeUploadItem,
    focusUploader,
    isUploadItemBusy,
    localeCode,
    localeDirection,
    mergeClassNames,
    mergeIcons,
    OUTCOME_ICONS,
    openUploaderDialog,
    resolveLocaleMessages,
    resolveMessages,
    syncClassNames,
    syncUploaderTheme,
    toInputAccept,
    type UploadController,
    type UploaderProps,
    uploaderModalParts,
    uploaderSurface,
    uploaderThemeKey,
    widgetButtons,
    withProvidedOptions,
  } from "../ui/uploader.js";
  import { getCalmLensContext } from "./context.js";
  import Icon from "./Icon.svelte";

  const UPLOADER_OPTION_NAMES = new Set<string>([
    "projectId",
    "uploaderId",
    "upload",
    "checkStatus",
    "token",
    "getToken",
    "tokenUrl",
    "accept",
    "maxFileSizeInBytes",
    "maxFileSize",
    "byType",
    "crop",
    "resize",
    "resumable",
    "autoUpload",
    "multiple",
    "maxFiles",
    "concurrency",
    "decisionTimeoutMs",
    "baseUrl",
    "fetch",
    "humanCheck",
    "cdnBaseUrl",
    "element",
    "messages",
    "createClient",
    "checkUpload",
    "onUploaded",
    "onRejected",
    "onFailed",
    "onRemoved",
  ]);

  let {
    disabled = false,
    capture,
    camera = false,
    modal = false,
    triggerLabel,
    locale: ownLocale,
    classNames: ownClassNames,
    theme,
    font,
    messages: overrides,
    icons,
    controller: external,
    class: className,
    style: styleAttr,
    ...rest
  }: UploaderProps & {
    class?: string;
    style?: string;
    [attribute: string]: unknown;
  } = $props();

  let root: HTMLElement | undefined = $state();
  // What a setCalmLensContext above gives, under the uploader's own options. The site's human
  // check shows below the uploader, in the colour scheme the theme applied.
  const provided = getCalmLensContext();
  const element = () => uploaderSurface(root);
  const locale = $derived(ownLocale ?? provided?.locale);
  const classNames = $derived(mergeClassNames(provided?.classNames, ownClassNames));

  const partitioned = $derived.by(() => {
    const options: Record<string, unknown> = {};
    const dom: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(rest)) {
      (UPLOADER_OPTION_NAMES.has(key) ? options : dom)[key] = entry;
    }
    const mergedMessages = resolveLocaleMessages(
      "uploader",
      locale,
      provided?.messages || overrides ? { ...provided?.messages, ...overrides } : undefined,
    );
    const controllerOptions = withProvidedOptions(provided, {
      element,
      messages: mergedMessages,
      icons: mergeIcons(provided?.icons, icons),
      ...options,
    });
    return { controllerOptions, mergedMessages, dom };
  });

  // Allocate a controller only when the caller did not supply an external one.
  let own: UploadController<File> | undefined = $state(
    untrack(() => (external ? undefined : createUploadController(partitioned.controllerOptions))),
  );
  $effect.pre(() => {
    if (external) return;
    const next = partitioned.controllerOptions;
    untrack(() => {
      if (!own) own = createUploadController(next);
      else own.setOptions(next);
    });
  });
  onMount(() => () => own?.clear());

  const queue = $derived(external ?? own!);
  const messages = $derived(resolveMessages(partitioned.mergedMessages));
  const effectiveTheme = $derived(theme !== undefined ? theme : provided?.theme);
  const effectiveIcons = $derived(mergeIcons(provided?.icons, icons));
  const view = $derived(describeUploader($queue, queue.options, messages));
  let dragging = $state(false);
  let input: HTMLInputElement | undefined = $state();
  let cameraInput: HTMLInputElement | undefined = $state();
  let dialog: HTMLDialogElement | undefined = $state();
  const label = $derived(triggerLabel ?? view.chooseLabel);

  // Svelte draws the parts, so their classes go on again as those change.
  $effect(() => {
    void [$queue, view, modal, camera];
    syncClassNames(root, classNames);
  });
  // The theme applies again only when its values, or the uploader whose own it reads, change.
  const themeKey = $derived(
    `${uploaderThemeKey({ theme: effectiveTheme, font })} ${queue.options.projectId} ${queue.options.uploaderId} ${queue.options.baseUrl} ${typeof queue.options.token === "string" ? queue.options.token : ""}`,
  );

  $effect(() => {
    void themeKey;
    const currentElement = root;
    const current = queue;
    const themeOptions = { theme: effectiveTheme, font };
    if (!currentElement) return;
    return untrack(() => syncUploaderTheme(currentElement, themeOptions, () => current.loadTheme()));
  });

  export function openPicker() {
    if (!disabled) input?.click();
  }
  export function openCamera() {
    if (!disabled) cameraInput?.click();
  }
  export function start() {
    return queue.start();
  }
  export function clear() {
    queue.clear();
  }
  export function focus() {
    focusUploader(root);
  }
  export function openModal() {
    openUploaderDialog(dialog);
  }
  export function closeModal() {
    closeUploaderDialog(dialog);
  }
  export function getController() {
    return queue;
  }

  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    if (!disabled) dragging = true;
  };
</script>

{#snippet layout()}
  {#if view.showDropzone}
    <!-- Keyboard users open the picker with the button; the zone adds drop and click targets. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <!-- biome-ignore lint/a11y/noStaticElementInteractions: the button inside is the accessible control -->
    <div
      data-cl-part="dropzone"
      data-cl-dragging={dragging || undefined}
      data-cl-disabled={disabled || undefined}
      onclick={openPicker}
      ondragover={onDragOver}
      ondragenter={onDragOver}
      ondragleave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dragging = false;
      }}
      ondrop={(event) => {
        event.preventDefault();
        dragging = false;
        if (!disabled && event.dataTransfer) queue.addFiles(event.dataTransfer.files);
      }}
      onpaste={(event) => {
        const files = event.clipboardData?.files;
        if (!disabled && files?.length) queue.addFiles(files);
      }}
    >
      <span data-cl-part="dropzone-icon"><Icon icons={effectiveIcons} name="upload" /></span>
      <div data-cl-part="dropzone-text">
        <p data-cl-part="dropzone-title">
          {dragging ? messages.dropzoneTitleDragging : messages.dropzoneTitle}
        </p>
        {#if view.hint}<p data-cl-part="dropzone-hint">{view.hint}</p>{/if}
      </div>
      <div data-cl-part="dropzone-actions">
        <button
          {...widgetButtons.choose}
          type="button"
          {disabled}
          onclick={(event) => {
            event.stopPropagation();
            openPicker();
          }}
        >
          {view.chooseLabel}
        </button>
        {#if camera}
          <button
            {...widgetButtons.camera}
            type="button"
            {disabled}
            onclick={(event) => {
              event.stopPropagation();
              openCamera();
            }}
          >
            <Icon icons={effectiveIcons} name="camera" />{messages.useCamera}
          </button>
        {/if}
      </div>
    </div>
  {/if}
  {#if camera}
    <input
      bind:this={cameraInput}
      type="file"
      hidden
      accept={toInputAccept(queue.options.accept)}
      capture="environment"
      {disabled}
      data-cl-camera=""
      onchange={(event) => {
        if (event.currentTarget.files) queue.addFiles(event.currentTarget.files);
        event.currentTarget.value = "";
      }}
    />
  {/if}
  <input
    bind:this={input}
    type="file"
    hidden
    accept={toInputAccept(queue.options.accept)}
    multiple={queue.options.multiple}
    {capture}
    {disabled}
    onchange={(event) => {
      if (event.currentTarget.files) queue.addFiles(event.currentTarget.files);
      event.currentTarget.value = "";
    }}
  />
  {#if $queue.items.length > 0}
    <ul data-cl-part="uploads">
      {#each $queue.items as item (item.key)}
        {@const itemView = describeUploadItem(item, messages, effectiveIcons)}
        <li data-cl-part="upload" data-cl-stage={item.stage} data-cl-outcome={itemView.outcome}>
          {#if item.previewUrl}
            <span data-cl-part="upload-thumb"><img src={item.previewUrl} alt="" /></span>
          {:else}
            <span data-cl-part="upload-thumb" data-cl-kind="file" aria-hidden="true"
              >{@html itemView.fileIcon}</span
            >
          {/if}
          <div data-cl-part="upload-body">
            <span data-cl-part="upload-name">{item.file.name}</span>
            <span data-cl-part="upload-size">{itemView.size}</span>
            {#if itemView.busy}
              {#if itemView.progressPercent === undefined}
                <progress data-cl-part="upload-progress" aria-label={itemView.message} max={100}
                ></progress>
              {:else}
                <progress
                  data-cl-part="upload-progress"
                  aria-label={itemView.message}
                  max={100}
                  value={itemView.progressPercent}
                ></progress>
              {/if}
            {/if}
            {#if itemView.message}
              <p data-cl-part="upload-message" role="status"
                >{#if itemView.outcome}<Icon
                    name={OUTCOME_ICONS[itemView.outcome]}
                    icons={effectiveIcons}
                    size={14}
                    part="status-icon"
                  />{/if}<span>{itemView.message}</span></p
              >
            {/if}
          </div>
          <div data-cl-part="upload-actions">
            {#if !view.showDropzone}
              <button
                {...widgetButtons.chooseAnother}
                type="button"
                {disabled}
                onclick={openPicker}
              >
                {messages.chooseAnother}
              </button>
            {/if}
            {#if itemView.canRetry}
              <button
                {...widgetButtons.retry}
                type="button"
                aria-label={messages.retry}
                title={messages.retry}
                onclick={() => queue.retry(item.key)}
              >
                <Icon icons={effectiveIcons} name="retry" />
              </button>
            {/if}
            <button
              {...widgetButtons.remove}
              type="button"
              aria-label={itemView.removeLabel}
              title={itemView.removeLabel}
              onclick={() =>
                isUploadItemBusy(item) ? queue.cancel(item.key) : queue.remove(item.key)}
            >
              <Icon icons={effectiveIcons} name="remove" />
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

<div
  {...partitioned.dom}
  bind:this={root}
  class={[className, classNames?.root].filter(Boolean).join(" ") || undefined}
  style={styleAttr}
  lang={localeCode(locale) ?? (partitioned.dom.lang as string | undefined)}
  dir={localeDirection(locale) ?? (partitioned.dom.dir as "ltr" | "rtl" | "auto" | undefined)}
  data-cl-widget="uploader"
>
  {#if modal}
    <button {...uploaderModalParts.trigger} type="button" {disabled} onclick={openModal}>{label}</button>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a press beside the dialog closes it, as Escape does -->
    <dialog
      {...uploaderModalParts.dialog}
      bind:this={dialog}
      aria-label={label}
      onclick={(event) => {
        if (event.target === event.currentTarget) closeModal();
      }}
    >
      <div {...uploaderModalParts.header}>
        <h2 {...uploaderModalParts.title}>{label}</h2>
        <button
          {...uploaderModalParts.close}
          type="button"
          aria-label={messages.cropCancel}
          onclick={closeModal}
        >
          <Icon icons={effectiveIcons} name="remove" />
        </button>
      </div>
      {@render layout()}
    </dialog>
  {:else}
    {@render layout()}
  {/if}
</div>
