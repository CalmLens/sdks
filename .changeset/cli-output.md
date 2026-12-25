---
"calmlens": minor
---

The CLI colours its output in a terminal, and leaves it plain in pipes, files and `--json`. `NO_COLOR`, `FORCE_COLOR` and `--no-color` override that. New commands: `calmlens whoami` shows the project and login in use and links to where you copy an API key and webhook secret, and `calmlens completion` prints a bash, zsh or fish completion script. A mistyped command or option names the likely one, and `--help` is a short list with examples on each command.

An option a command doesn't take is now refused instead of ignored, so `calmlens apply --dry-run` no longer applies the changes. `apply --prune` asks before it deletes anything when run in a terminal; pass `--yes` to skip that. An `apply` refused partway says what was saved, and when the saved login lacks access it offers to sign you in again, then makes the remaining changes. It never asks in CI or without a terminal.
