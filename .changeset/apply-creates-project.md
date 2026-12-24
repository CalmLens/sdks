---
"calmlens": minor
---

`calmlens.config.json` can name its `project`. `calmlens apply` then opens your browser to create that project, or choose it if it exists, and keeps a login for it. `calmlens login --configure` asks for access to change a project's policies, uploaders, lenses, metadata fields and settings, which `plan` and `apply` need.

`calmlens apply` no longer stops with a revision conflict when a file changes both the project's policy and its settings or metadata fields. The offline mock moves the settings revision when a policy is assigned, as the API does.
