---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

`classification.moderation` now says who made the decision in force and why. `decidedBy` is `automated` or `reviewer` (`null` while there is no decision), and `flaggedCategories` lists the categories behind the decision in force: the reviewer's when a reviewer's decision is in force, else the automated decision's. What automated moderation decided moves into `automated` (`null` until it decides): `decision` (previously `automatedStatus`), `source`, `policy`, `rule`, `explanationComplete`, `categories` and its own `flaggedCategories`. `review` is the reviewer's decision in force, the latest that changed the asset's decision (`decision`, `categories`, `note`, `at`, `actor`, `reviewId`, `appealId`), or `null`. The old top-level `automatedStatus`, `source`, `policy`, `rule`, `explanationComplete` and `categories` are gone. `pendingReview`, `regions`, `raw`, `timeline` and `history` are unchanged. Mocks and testing helpers report reviewer decisions the same way.
