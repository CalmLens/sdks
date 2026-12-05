---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-go": patch
"@calmlens/sdk-php": patch
---

An idempotency key the API would refuse now fails before the request is sent, with the API's own code, `idempotency/invalid-key`: keys take 1 to 255 printable ASCII characters once spaces and tabs at either end are trimmed. Keys with other characters, such as accented letters or emoji, previously failed with a different code in each SDK, or with a raw `TypeError` in JavaScript.
