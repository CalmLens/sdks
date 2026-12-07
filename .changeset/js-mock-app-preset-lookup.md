---
"@calmlens/sdk": patch
---

- `MockCalmLensAppClient` now resolves upload presets ensured on `mockOptions.server` via `uploadPresets.ensure()`, applying their access, content-type, size, visibility, decision-display, and processing feature settings automatically (with `mockOptions.preset` still overriding individual fields).
- Updated `MockDecision#pendingReview` JSDoc to match current API and mock behavior where `assets.decide()` clears `pendingReview`.
