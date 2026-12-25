---
"calmlens": minor
---

Uploads take a `folder` by its path: `folder: { path: "users/123/board-456", createIfMissing: true }` puts the asset in that folder and creates the folders that don't exist yet, which needs `folders:create`. Without `createIfMissing`, a missing folder is refused with `folder/not-found`. It works wherever `folderId` does when creating assets and classifying text, and in the mocks. Send one or the other.
