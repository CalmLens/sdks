<script lang="ts">
  import { onMount } from "svelte";
  import {
    createUploadController,
    describeUploader,
    describeUploadItem,
    isUploadItemBusy,
    resolveMessages,
    syncUploaderTheme,
    type UploaderProps,
    uploaderThemeKey,
    widgetButtons,
    withProvidedOptions,
  } from "../ui.js";
  import { getCalmLensContext } from "./context.js";
  import Icon from "./Icon.svelte";

  let {
    disabled = false,
    capture,
    camera = false,
    theme,
    font,
    messages: overrides,
    icons,
    controller: external,
    ...options
  }: UploaderProps = $props();

  let root: HTMLElement | undefined = $state();
  // What a setCalmLensContext above gives, under the uploader's own options. The site's human
  // check shows below the uploader, in the colour scheme the theme applied.
  const provided = getCalmLensContext();
  const element = () => root;
  // The latest options, without restarting uploads when the parent re-renders.
  const own = createUploadController(
    withProvidedOptions(provided, { element, messages: overrides, ...options }),
  );
  $effect.pre(() => {
    if (!external)
      own.setOptions(withProvidedOptions(provided, { element, messages: overrides, ...options }));
  });
  onMount(() => () => own.clear());

  const queue = $derived(external ?? own);
  const messages = $derived(resolveMessages(overrides));
  const view = $derived(describeUploader($queue, queue.options, messages));
  let dragging = $state(false);
  let input: HTMLInputElement | undefined = $state();
  let cameraInput: HTMLInputElement | undefined = $state();
  // The theme applies again only when its values, or the uploader whose own it reads, change.
  const themeKey = $derived(
    `${uploaderThemeKey({ theme, font })} ${options.uploaderId} ${options.baseUrl}`,
  );

  $effect(() => {
    void themeKey;
    const element = root;
    const current = queue;
    if (!element) return;
    return syncUploaderTheme(element, { theme, font }, () => current.loadTheme());
  });

  const openPicker = () => {
    if (!disabled) input?.click();
  };
  const openCamera = () => {
    if (!disabled) cameraInput?.click();
  };
  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    if (!disabled) dragging = true;
  };
</script>

<div bind:this={root} data-cl-widget="uploader">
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
      <span data-cl-part="dropzone-icon"><Icon {icons} name="upload" /></span>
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
            <Icon {icons} name="camera" />{messages.useCamera}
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
      accept={queue.options.accept}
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
    accept={queue.options.accept}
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
        {@const itemView = describeUploadItem(item, messages, icons)}
        <li data-cl-part="upload" data-cl-stage={item.stage} data-cl-outcome={itemView.outcome}>
          {#if item.previewUrl}
            <img data-cl-part="upload-thumb" src={item.previewUrl} alt="" />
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
              <p data-cl-part="upload-message" role="status">{itemView.message}</p>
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
                <Icon {icons} name="retry" />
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
              <Icon {icons} name="remove" />
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>
