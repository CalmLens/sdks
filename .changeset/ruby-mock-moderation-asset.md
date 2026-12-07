---
"@calmlens/sdk-ruby": patch
---

- `MockModerationInput#asset` is now wrapped as a `CalmLens::Asset` (instead of a raw `Hash`), so `moderate:` callbacks can read snake_case attributes (`input.asset.type`, `input.asset.author_id`) as well as camelCase string keys (`input.asset['type']`, `input.asset['authorId']`).
