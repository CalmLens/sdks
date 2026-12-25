---
"calmlens": minor
---

`calmlens keys create --save-to .env.local` creates a project API key for your server and saves it as `CALMLENS_API_KEY`, with `CALMLENS_PROJECT_ID`. You approve each key in your browser, which shows its name, access and project first. `--print` prints it instead, `--preset` chooses its access and `--name` its name. It asks before replacing a key the file already has, or saving to a file git doesn't ignore.
