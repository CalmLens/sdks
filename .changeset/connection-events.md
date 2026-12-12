---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

New event types for the hosted Discord bot: `connection.connected` when a server is connected, `connection.disconnected` when the bot stops moderating it (with a `reason`), and `connection.action-taken` for each message the bot removes, with their fact keys (`connection-id`, `platform`, `connection-name`, `actions`, `channel-id`, `message-url` and `timed-out-until`, alongside `reason`, `thread-id` and `author-id`). Go has `ConnectionFacts` and `ConnectionActionTakenFacts` to decode them.
