---
"@calmlens/sdk-java": patch
---

`RequestOptions.Builder.setIdempotencyKey`'s documentation says that spaces at either end of a key are trimmed in transit, so `" order-17 "` is the same key as `"order-17"`.
