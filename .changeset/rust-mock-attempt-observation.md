---
"@calmlens/sdk-rust": patch
---

`MockOptions` takes `on_attempt` and `app_info`, passed to the mock's client, so tests can check request logging offline with the real operation names.
