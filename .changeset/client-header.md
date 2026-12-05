---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

Every request to the API and the CDN carries an `X-CalmLens-Client` header naming the SDK and its version, such as `calmlens-js/0.45.0`, including from browsers, where the SDK can't set `User-Agent`. A request's own headers can't replace it.
