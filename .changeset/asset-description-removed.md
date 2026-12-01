---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

Breaking: assets no longer have a `description`. `Asset` drops the field, and uploads, `text.classify` and `assets.update` no longer take it (Java's `setDescription` and `clearDescription`, Rust's `description` and `clear_description` and Go's `Description` fields are gone). Keyword search now finds text by its own words: `matchedFields` reports `content.extractedText` instead of `description`, and each mock's search matches the text an asset keeps until its content is removed.
