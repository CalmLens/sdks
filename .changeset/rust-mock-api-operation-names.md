---
"@calmlens/sdk-rust": minor
---

The mock's failure options now take API operation names, the names `on_attempt` reports and every other SDK's mock uses, such as `assets.create`, `assets.uploadPart`, `cdn.serve` or `ensureLenses`. Method paths such as `assets().upload_part` are no longer accepted.
