---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-go": patch
"@calmlens/sdk-php": patch
---

The mocks match hash list entries as CalmLens does, by distance: a hash up to 31 bits away matches, a block list blocks matches up to 16 bits away and flags looser ones, and the closest come first. `setPerceptualHash` (`set_perceptual_hash` in Python, Ruby and Rust, `SetPerceptualHash` in Go) declares the perceptual hash and quality the mock gives an image with exactly those bytes, so a test can make a resized or recompressed copy a near match of a listed image.
