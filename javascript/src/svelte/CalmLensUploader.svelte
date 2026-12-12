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
  const own = createUploadController(withProvidedOptions(provided, { element, ...options }));
  $effect.pre(() => {
    if (!external) own.setOptions(withProvidedOptions(provided, { element, ...options }));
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

<div bind:this={root} class="calmlens-uploader">
  {#if view.showDropzone}
    <!-- Keyboard users open the picker with the button; the zone adds drop and click targets. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <!-- biome-ignore lint/a11y/noStaticElementInteractions: the button inside is the accessible control -->
    <div
      class="calmlens-dropzone"
      data-dragging={dragging || undefined}
      data-disabled={disabled || undefined}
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
      <span class="calmlens-dropzone__icon"><Icon {icons} name="upload" /></span>
      <div class="calmlens-dropzone__text">
        <p class="calmlens-dropzone__title">
          {dragging ? messages.dropzoneTitleDragging : messages.dropzoneTitle}
        </p>
        {#if view.hint}<p class="calmlens-dropzone__hint">{view.hint}</p>{/if}
      </div>
      <div class="calmlens-dropzone__actions">
        <button
          type="button"
          class="calmlens-button"
          data-variant="outline"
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
            type="button"
            class="calmlens-button calmlens-camera-button"
            data-variant="outline"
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
      data-camera=""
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
    <ul class="calmlens-uploads">
      {#each $queue.items as item (item.key)}
        {@const itemView = describeUploadItem(item, messages, icons)}
        <li class="calmlens-upload" data-stage={item.stage} data-outcome={itemView.outcome}>
          {#if item.previewUrl}
            <img class="calmlens-upload__thumb" src={item.previewUrl} alt="" />
          {:else}
            <span class="calmlens-upload__thumb" data-kind="file" aria-hidden="true"
              >{@html itemView.fileIcon}</span
            >
          {/if}
          <div class="calmlens-upload__body">
            <span class="calmlens-upload__name">{item.file.name}</span>
            <span class="calmlens-upload__size">{itemView.size}</span>
            {#if itemView.busy}
              {#if itemView.progressPercent === undefined}
                <progress class="calmlens-progress" aria-label={itemView.message} max={100}
                ></progress>
              {:else}
                <progress
                  class="calmlens-progress"
                  aria-label={itemView.message}
                  max={100}
                  value={itemView.progressPercent}
                ></progress>
              {/if}
            {/if}
            {#if itemView.message}
              <p class="calmlens-upload__message" role="status">{itemView.message}</p>
            {/if}
          </div>
          <div class="calmlens-upload__actions">
            {#if !view.showDropzone}
              <button
                type="button"
                class="calmlens-button"
                data-variant="outline"
                data-size="small"
                {disabled}
                onclick={openPicker}
              >
                {messages.chooseAnother}
              </button>
            {/if}
            {#if itemView.canRetry}
              <button
                type="button"
                class="calmlens-icon-button"
                aria-label={messages.retry}
                title={messages.retry}
                onclick={() => queue.retry(item.key)}
              >
                <Icon {icons} name="retry" />
              </button>
            {/if}
            <button
              type="button"
              class="calmlens-icon-button"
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
