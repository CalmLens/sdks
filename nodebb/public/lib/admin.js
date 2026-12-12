// The CalmLens settings page in NodeBB's admin panel (plugin.json `modules`).

import { load, save } from "settings";

export function init() {
  const form = $(".calmlens-settings");
  load("calmlens", form);
  $("#save").on("click", () => save("calmlens", form));
}
