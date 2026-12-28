# CalmLens Rust SDK

The Rust SDK for [CalmLens](https://calmlens.com) moderation, storage and CDN delivery: an async client (Tokio and reqwest), an optional blocking client, typed models, streamed uploads and downloads, retries with idempotency keys, webhook verification and an offline mock. It requires Rust 1.88 or later.

## Installation

```sh
cargo add calmlens
cargo add tokio --features macros,rt-multi-thread
```

| Feature           | Default | Adds                                                                                                             |
| ----------------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `async`           | yes     | The async `calmlens::ServerClient`                                                                               |
| `rustls`          | yes     | TLS through rustls, verifying certificates with the operating system's store                                     |
| `native-tls`      |         | TLS through the platform library                                                                                 |
| `blocking`        |         | `calmlens::blocking::ServerClient`, the same API without `async`                                                 |
| `tracing`         |         | A `tracing` event, with the target `calmlens`, for every HTTP attempt                                            |
| `testing`         |         | `calmlens::testing`: the offline mock and test input generators, for `[dev-dependencies]` or a smoke-test binary |
| `strict-contract` |         | For the SDK's own contract tests only; don't enable it in applications                                           |

With `default-features = false` the crate contains only the models and the webhook helpers, with no HTTP stack, for services that only receive webhooks.

Versions follow semantic versioning: see [Versioning and support](https://calmlens.com/docs/sdk#versioning-and-support). The minimum supported Rust version is 1.88; a minor release may raise it to a version released at least six months earlier, and a patch release never does.

## Clients

| Client                                | Use it for                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `calmlens::ServerClient`              | Async servers. Create one at startup and share it: clones share connections |
| `calmlens::blocking::ServerClient`    | Synchronous code; never call it directly from async code                    |
| `calmlens::testing::MockServerClient` | Offline tests, with queued responses or an in-memory CalmLens               |

## Quick start

Create an API key and copy your project ID as described in [Authentication](https://calmlens.com/docs/guides/authentication), and keep them on your server.

```rust
use calmlens::{models::*, ServerClient};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let client = ServerClient::new(
        std::env::var("CALMLENS_API_KEY")?,
        std::env::var("CALMLENS_PROJECT_ID")?,
    )?;
    let asset = client.assets().classify(SubmitAsset::text("Hello world")).await?;
    if asset.classification.moderation.decision == Some(AssetModerationDecision::Allowed) {
        println!("{}", asset.id);
    }
    let queued = client
        .assets()
        .create(SubmitAsset::new("note.txt", Content::bytes(b"Hello".to_vec(), "text/plain")))
        .await?;
    client
        .assets()
        .update(UpdateAsset::new(queued.id).name("Note").clear_external_id())
        .await?;
    Ok(())
}
```

`assets().classify` and `text().classify` wait for the decision; `assets().create` queues processing, and `assets().wait_for_decision` or a webhook reports the result. `wait_for_decision` returns once the asset is settled: its `classification.status` is `completed`, with the decision in `classification.moderation.decision`, or `failed`, with the reason in `classification.failure_reason`. While it is `queued` or `processing` it keeps waiting. The decision decides delivery:

| Decision         | Meaning                                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| `None`           | Not decided yet; don't show the content                                                                   |
| `allowed`        | Show it                                                                                                   |
| `limited`        | Delivered like `allowed`, but reduce its reach: keep it out of recommendations and rank it lower          |
| `age-restricted` | Show it only behind your own age check; the CDN requires `ViewerClaims::new().age_confirmed(true)`      |
| `blocked`        | Not delivered; the content is kept                                                                        |
| `purged`         | Not delivered, and the stored content is deleted                                                          |

Jurisdiction rules can make the outcome stricter for viewers in some countries: serve the content through CalmLens URLs with the viewer's region ([Viewer region](https://calmlens.com/docs/guides/jurisdiction-rules#viewer-region)), or apply `classification.moderation.regions` when you serve your own copies ([Self-hosted content](https://calmlens.com/docs/guides/jurisdiction-rules#self-hosted-content)).

Treat a missing or unknown decision as not allowed:

```rust
let publishable = matches!(
    asset.classification.moderation.decision,
    Some(AssetModerationDecision::Allowed | AssetModerationDecision::Limited)
);
```

Options types are `#[non_exhaustive]`: build them with `new`, which takes the required fields, and the chained setters (`clear_*` sends `null`), so a minor release can add an option. Enums keep values this SDK version doesn't list as `Unknown`; to act on one, compare `as_str()` in a `_` arm rather than matching `Unknown`, which stops matching once a later version lists the value.

## What you can do

- Classify text and files, and read the decision: [Rust SDK](https://calmlens.com/docs/sdk/rust#moderate-content), [Reading classification results](https://calmlens.com/docs/guides/classification-results)
- Wait for queued decisions: [Waiting for a decision](https://calmlens.com/docs/sdk/rust#waiting-for-a-decision)
- Stream uploads from bytes, readers, streams and files, with content over 8 MiB sent in resumable parts automatically: [Uploads](https://calmlens.com/docs/sdk/rust/reference#uploads), [Multipart uploads](https://calmlens.com/docs/guides/multipart-uploads)
- Turn on OCR and other optional analyses: [Processing features](https://calmlens.com/docs/sdk/rust/reference#processing-features)
- Moderate replies with their conversation: [Conversations](https://calmlens.com/docs/sdk/rust/reference#conversations)
- Declare a project's configuration in code, sending each `revision` you read to refuse a change made since: `uploaders()` (`list`, `iterate`, `ensure` by key, `delete`), `projects()` (`retrieve_settings`, `replace_settings`, `update_settings`) and `metadata_fields()` (`list`, `ensure` by ID, `delete`): [Uploaders](https://calmlens.com/docs/guides/uploaders)
- Sign scoped client tokens (`clct_…`) with `client_tokens().sign` for browsers and apps: media picker `Read`, browser `Upload`, and Discussions SSO `Author` — [Client tokens](https://calmlens.com/docs/sdk/rust/reference#client-tokens), [Uploaders](https://calmlens.com/docs/guides/uploaders)
- Manage assets, folders and batches, and record reviewer decisions: [Methods](https://calmlens.com/docs/sdk/rust#methods), [Reviewer decisions](https://calmlens.com/docs/sdk/rust/reference#reviewer-decisions), [Batch operations](https://calmlens.com/docs/sdk/rust/reference#batch-operations)
- Build asset URLs with lenses and transforms, sign private assets' URLs, read their display info and stream content: [CDN URLs](https://calmlens.com/docs/sdk/rust/reference#cdn-urls), [Delivering assets](https://calmlens.com/docs/guides/delivering-assets)
- Track the authors your uploads and Discussions name with `author_id`: `authors()` (`list`, `retrieve`, `update`, `list_signals`, `delete`, `export`, `delete_avatar`, `update_profile`, `end_sessions`) gives each one's strikes and the bot and spam signals CalmLens recorded on them, and lets you watch, suspend, ban or reinstate them. Authors with a `profile` support `export` (everything CalmLens holds about them), `delete` (erases them), `delete_avatar` (removes their picture), `update_profile` (turns their reply emails on or off) and `end_sessions` (signs them out everywhere)
- Configure web origins and native apps in [project settings](https://calmlens.com/docs/guides/project-settings) with `projects().update_settings`, and import existing posts with `discussions().import`. Use a thread namespace to keep discussions with the same key separate.
- Serve the project's assets from hostnames of your own with `domains()` (`list`, `iterate`, `create`, `retrieve`, `update`, `delete`): add each domain's `verification_record` (TXT) and `dns_record` (CNAME) at your DNS provider, and it becomes `active` once both are found and its certificate is issued
- [Share a folder or a set of files](https://calmlens.com/docs/guides/shared-pages) as a moderated page with `shared_pages()`, with an expiry, a password and downloads you control
- Block known images with hash lists: [Hash lists](https://calmlens.com/docs/sdk/rust/reference#hash-lists)
- Page through assets and poll the events feed: [Pagination](https://calmlens.com/docs/sdk/rust#pagination), [Events](https://calmlens.com/docs/api/events)
- Verify webhooks with axum or actix-web: [Webhooks](https://calmlens.com/docs/sdk/rust#webhooks), [Webhook helpers](https://calmlens.com/docs/sdk/rust/reference#webhook-helpers)
- Configure timeouts, retries, a proxy, extra root certificates and your app's name, and override them per call: [Client configuration](https://calmlens.com/docs/sdk/rust/reference#client-configuration), [Retries and idempotency](https://calmlens.com/docs/sdk/rust/reference#retries-and-idempotency)
- Observe every HTTP attempt with a hook, `tracing` or `CALMLENS_LOG`, read each result's `last_response()`, and call endpoints without a method through `request`: [Client configuration](https://calmlens.com/docs/sdk/rust/reference#client-configuration)
- Handle errors by kind or code: [Errors and retries](https://calmlens.com/docs/sdk/rust#errors-and-retries), [Error details](https://calmlens.com/docs/sdk/rust/reference#error-details)

## Testing

`calmlens::testing::MockServerClient` (feature `testing`) runs your code offline against queued responses or an in-memory CalmLens that simulates moderation outcomes, events and CDN delivery. Against a real project, `generate_test_text_code`, `paint_test_image` and `generate_media_test_code` build signed test inputs, with your project's test input key, that CalmLens decides as a chosen scenario. See [Rust testing](https://calmlens.com/docs/sdk/rust/testing).

## Links

- [Documentation](https://calmlens.com/docs/sdk/rust)
- [API reference](https://calmlens.com/docs/api)
- [Changelog](https://github.com/CalmLens/sdks/blob/main/rust/CHANGELOG.md)
- [License](https://github.com/CalmLens/sdks/blob/main/rust/LICENSE) (MIT)
