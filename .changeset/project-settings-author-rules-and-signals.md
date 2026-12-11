---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

Project settings read and change `authorRules` and `authorSignals` (preview): the author rule, which gives authors a status automatically when they collect enough strikes, and the bot and spam signals, which give an author a strike or watch them when they post faster than a person plausibly could or repeat the same content. Reading settings returns both with their defaults; a patch changes only the members it sends, and `null` returns either to its default. Every mock answers them the same way.
