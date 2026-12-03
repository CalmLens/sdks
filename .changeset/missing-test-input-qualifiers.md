---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-php": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-rust": patch
---

A test input instance without a `qualifiers` list (`null` in Java) is still `sdk/invalid-argument`, and its details now name the `category`, a `reason` of `missing-qualifiers` and the category's qualifiers in `allowed`, as an unknown qualifier's do. Give an empty list for an instance with no qualifiers. The JavaScript, Python, Ruby and PHP qualifier error constants include the new reason. Rust's `EventType` lists only the event types the API sends.
