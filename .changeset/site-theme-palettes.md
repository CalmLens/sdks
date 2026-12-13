---
"@calmlens/sdk": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-php": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-swift": minor
---

Change `SiteTheme` (`CalmLensTheme` in Swift) to set separate `light` and `dark` colour palettes together, each with `primary` and `surface`, and remove `background`. On updates, providing a `light` or `dark` palette replaces that palette whole. Widgets keep a transparent background on the host page and use `surface` for popovers, menus, fields and cards (defaulting to white in light mode and dark grey in dark mode) with softer borders.
