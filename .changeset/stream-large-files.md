---
"calmlens": patch
"@calmlens/sdk-swift": patch
---

Large files use less memory. JavaScript uploads of a `Blob` or `File` are sent without being read into memory first, and `calmlens import` downloads originals to a temporary file. The Swift server SDK streams uploads from files and streams, and downloads straight to a file.
