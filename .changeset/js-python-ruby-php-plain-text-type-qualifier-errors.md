---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-php": patch
---

Plain text content without a type is `text/plain`, as in the API: `type` can be left out of `{ plainText }` / `plain_text` content (not a multipart part) on `assets.create` and `assets.classify`, and the mocks accept a JSON `content` without `type`. PHP now says the type is missing when other content has none. Test input qualifier mistakes now have their own errors: an unknown qualifier for the category (listing the category's qualifiers), a qualifier the input type sets itself, and a repeated qualifier. Each is still `sdk/invalid-argument`, with details naming the `category` and `qualifier` and a `reason` of `unknown-qualifier` (with `allowed`), `input-type-qualifier` or `repeated-qualifier`, as in Go, Rust and Java; JavaScript's details also give the field's `path`. JavaScript exports `TEST_INPUT_QUALIFIER_ERRORS` and `getTestInputQualifiers`, Python `TEST_INPUT_QUALIFIER_ERRORS` and `allowed_test_input_qualifiers`, Ruby `TestInputs::QUALIFIER_ERRORS`, and PHP `TestInputs::QUALIFIER_ERRORS` and `TestInputs::qualifiersFor`.
