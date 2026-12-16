<script lang="ts">
  import { ICON_ATTRIBUTES, type IconName, iconPath, type WidgetIcons } from "../ui/Icons.js";

  let { name, icons, size, part }: { name: IconName; icons?: WidgetIcons; size?: number; part?: string } = $props();
</script>

<svg
  {...ICON_ATTRIBUTES}
  width={size ?? ICON_ATTRIBUTES.width}
  height={size ?? ICON_ATTRIBUTES.height}
  data-cl-part={part}
><path d={iconPath(name, icons)} /></svg>
