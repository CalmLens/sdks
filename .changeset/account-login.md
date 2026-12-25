---
"calmlens": minor
---

`calmlens login` signs in to your CalmLens account instead of one project, so one sign-in works in every project you can open. Commands use the project in `--project-id`, else the one `calmlens.config.json` names in the folder (by `project`, or the new `projectId`), else the one given to `calmlens login --project-id`, else your only project. `calmlens projects` lists them. `calmlens apply` asks before it creates a project the file names, and `--configure` is no longer needed. Logins from earlier versions keep working.

The server client names its project on policy requests, so it works with an account key.
