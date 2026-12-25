---
"calmlens": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
"@calmlens/sdk-swift": minor
---

Private threads: conversations that only the authors you list can read and post in.

- `threads.create` takes `visibility: "private"` and `members`, and `threads.update` replaces the members.
- `threads.delete` deletes a thread with its posts and their uploads.
- Posts in a private thread can carry audio, such as voice messages.
- Author tokens can say that the reader's age is confirmed, which lets confirmed adults send and open age-restricted messages in private threads.
