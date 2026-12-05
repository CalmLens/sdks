---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

The mock's API answers now carry a `Server-Timing` header, as the API's do, with the time the in-memory API took as the server's total, so attempt hooks and API errors report server timing and client overhead offline as they do for live requests, and timing code can be tested against the mock. A simulated network failure or timeout still has none.
