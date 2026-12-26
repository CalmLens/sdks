<script lang="ts">
  import { type IconName, iconAttributes, iconPath, type WidgetIcons } from "../ui/Icons.js";

  let { name, icons, size, part }: { name: IconName; icons?: WidgetIcons; size?: number; part?: string } = $props();
  const attributes = $derived(iconAttributes(name, icons));
</script>

<svg
  {...attributes}
  width={size ?? attributes.width}
  height={size ?? attributes.height}
  data-cl-part={part}
><path d={iconPath(name, icons)} /></svg>
