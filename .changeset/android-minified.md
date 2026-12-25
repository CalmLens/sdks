---
"@calmlens/sdk-java": patch
"@calmlens/react-native": patch
---

Minified Android release builds need no extra rules for the CalmLens library, and its views no longer crash when they open in one. In React Native on Android, the views now follow light and dark mode, use the theme's colours throughout, and scroll the field being typed in into view above the keyboard. `CalmLensChat`, `CalmLensReviewQueue` and `CalmLensPhotoEditor` draw no background of their own unless the theme gives one.
