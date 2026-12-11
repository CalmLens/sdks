---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

- Every server SDK has `sites`, `commentThreads`, `comments` and `commenters` resources for CalmLens Comments: manage a project's sites with their origins and comments settings, import comments from another comment system, close or reopen threads, feature, take down or restore comments, and export or erase a commenter.
- `commenterTokens.sign` signs a commenter token locally, signing your signed-in user in to the comments widget, and each SDK's testing module can sign one at a fixed time to compare exact tokens.
- The in-memory mocks keep sites, threads, comments and commenters too, with imported comments, moderator removals and commenter erasure working as in CalmLens.
