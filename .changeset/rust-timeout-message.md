---
"@calmlens/sdk-rust": patch
---

- An `sdk/timeout` from a request cut off by its timeout or by the call's `RequestOptions::deadline` says the request timed out and after how many milliseconds, instead of the HTTP library's "error sending request for url"; that error stays its `source()`. A timeout while reading a response body also says it timed out.
