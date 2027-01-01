---
"calmlens": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-php": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-swift": minor
---

Policy rules and category actions take `review`, which also sends matching content to the human review queue, whatever the action does with it meanwhile. A category's result has `review` when it did, and such a review's reason is `policy`.
