---
"calmlens": minor
---

Consolidate client tokens to a single offline-signed `clct_` token (`clientTokens.sign`), fold `projectSettings` into `projects.*Settings` (`retrieveSettings`, `replaceSettings`, `updateSettings`), move `importDiscussions` onto `discussions` (`discussions.import` / `import_posts` / `importPosts`), move `ensureLens` / `ensureLenses` onto `lenses.ensure`, switch `authors.listSignals` to `pageSize`, nest `DELETE /hash-lists/:hashListId/entries/:entryId` (`hashLists.removeEntry` takes both IDs), unify web and React Native widget `projectId` / `project-id` props, pluralize `/parts` and `/decisions` endpoints, and add the Cloudinary integration.
