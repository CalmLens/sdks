<script lang="ts">
  import { ICON_ATTRIBUTES, type IconName, iconPath, type WidgetIcons } from "../ui.js";

  let { name, icons }: { name: IconName; icons?: WidgetIcons } = $props();
</script>

<svg {...ICON_ATTRIBUTES}><path d={iconPath(name, icons)} /></svg>
