# CalmLens Python SDK

Server-side Python SDK for [CalmLens](https://calmlens.com) content moderation, storage and CDN delivery.
It requires Python 3.10 or later, has no runtime dependencies and is fully typed (`py.typed`, checked with `mypy --strict`),
with a synchronous client and an asynchronous one.

## Install

```sh
python -m pip install calmlens
```

Versions follow semantic versioning: see [Versioning and support](https://calmlens.com/docs/sdk#versioning-and-support).

## Quick start

Create an API key and copy your project ID as described in
[Authentication](https://calmlens.com/docs/guides/authentication). Keep both on your server.

```python
import os
from calmlens import CalmLensServerClient

client = CalmLensServerClient(
    api_key=os.environ["CALMLENS_API_KEY"],
    project_id=os.environ["CALMLENS_PROJECT_ID"],
)

asset = client.text.classify(text="Great photo!", external_id="comment-42")
if asset.classification.moderation.decision == "allowed":
    print("Allowed: safe to show")

with open("photo.jpg", "rb") as file:  # streamed, not read into memory
    queued = client.assets.create(name="photo.jpg", content={"data": file, "type": "image/jpeg"})

decided = client.assets.wait_for_decision(asset_id=queued.id, timeout=30)
print(decided.last_response.request_id)
```

Methods take snake_case keyword arguments, and dict options (such as `processing_options`) take
snake_case keys. Results are typed objects from `calmlens.types`, read through snake_case attributes
(`asset.classification.moderation.decision`); `to_dict()` returns the API's JSON. Lists return a
page you can iterate, with `auto_paging_iter()` for every page after it. Every method takes
per-call `options` such as `{"timeout": 10, "idempotency_key": "..."}`. From `asyncio`, use
`AsyncCalmLensServerClient`, which has the same methods, awaitable.

`assets.create` returns without waiting for the decision; `assets.classify` and `text.classify` wait for it.
Act on `classification.moderation.decision`:

| Status           | What to do                                                                    |
| ---------------- | ----------------------------------------------------------------------------- |
| `None`           | Moderation hasn't decided yet: wait, poll or handle a webhook.                |
| `allowed`        | Show the content.                                                             |
| `limited`        | Show it with reduced reach: keep it out of recommendations and notifications. |
| `age-restricted` | Show it only to viewers your app has age-checked.                             |
| `blocked`        | Don't show it. The content is kept for review.                                |
| `purged`         | Don't show it. The stored content has been deleted.                           |

Jurisdiction rules can make the outcome stricter for viewers in some countries: serve the content through CalmLens URLs with the viewer's region ([Viewer region](https://calmlens.com/docs/guides/jurisdiction-rules#viewer-region)), or apply `classification.moderation.regions` when you serve your own copies ([Self-hosted content](https://calmlens.com/docs/guides/jurisdiction-rules#self-hosted-content)).

Treat a status you don't recognise, and a failed request, as not allowed.

## What you can do

- [Moderate text, images, audio and video](https://calmlens.com/docs/sdk/python#moderate-content) and
  [read the classification report](https://calmlens.com/docs/guides/classification-results).
- [Stream uploads](https://calmlens.com/docs/sdk/python/reference#uploads), including
  [multipart uploads](https://calmlens.com/docs/sdk/python/reference#multipart-uploads) and uploads from a URL.
- [Moderate replies with their conversation](https://calmlens.com/docs/sdk/python/reference#replies-in-a-conversation).
- [Sign client tokens](https://calmlens.com/docs/sdk/python/reference#client-tokens) for
  [uploaders](https://calmlens.com/docs/guides/uploaders), the media picker, and discussions
  used from browsers.
- [Manage assets](https://calmlens.com/docs/sdk/python/reference#assets): list, search, update, move, retry,
  page through an audio or video asset's findings timeline, record reviewer decisions and delete content.
- [Organise assets in folders](https://calmlens.com/docs/sdk/python/reference#folders) and
  [compare uploads with hash lists](https://calmlens.com/docs/sdk/python/reference#hash-lists).
- [Manage the organisation's moderation policies](https://calmlens.com/docs/sdk/python/reference#policies)
  and choose the one each project uses.
- Keep project configuration in code: `client.uploaders` (`list`, `iter`, `retrieve`, `create`, `update`, `ensure`, `delete`),
  `client.projects` (`retrieve_settings`, `replace_settings`, `update_settings`) and `client.metadata_fields` (`list`, `retrieve`, `create`, `update`, `ensure`, `delete`). `ensure`
  creates or replaces [uploaders](https://calmlens.com/docs/guides/uploaders) by key and metadata fields by ID.
  Send the `revision` you read to refuse a change made since. Use a thread namespace to keep discussions with the same key separate.
- Let editors pick from the project's library in the media picker without an API key in the browser.
  `client.client_tokens.sign(read={"folder_id": ..., "accept": "image,.pdf"})` signs a short-lived,
  read-only `clct_…` token locally with no network request. Create one per editor session on your server.
- Serve assets from hostnames of your own: `client.domains` (`list`, `iter`, `create`, `retrieve`, `update`,
  `delete`). Add a new domain's `verification_record` (TXT) and `dns_record` (CNAME) at your DNS
  provider; it becomes `active` once both are found and its certificate is issued.
- [Share a folder or a set of files](https://calmlens.com/docs/guides/shared-pages) as a moderated page with
  `client.shared_pages`, with an expiry, a password and downloads you control.
- [Deliver content through the CDN](https://calmlens.com/docs/sdk/python/reference#cdn) with
  [lenses and transforms](https://calmlens.com/docs/sdk/python/reference#lenses), signed URLs and
  [viewer claims](https://calmlens.com/docs/sdk/python/reference#viewer-claims).
- [Verify and parse webhooks](https://calmlens.com/docs/sdk/python/reference#webhooks) from Flask, Django or
  FastAPI, or [poll the events feed](https://calmlens.com/docs/sdk/python/reference#events-feed).
- [Handle errors](https://calmlens.com/docs/sdk/python/reference#errors) with stable error codes and a class per
  kind of failure, such as `CalmLensNotFoundError` and `CalmLensRateLimitError`, and rely on
  [safe retries and idempotency keys](https://calmlens.com/docs/sdk/python/reference#retries-and-idempotency).
- [Configure the client](https://calmlens.com/docs/sdk/python/reference#configuration): timeouts, proxies,
  TLS settings, your own transport, logging (`CALMLENS_LOG`), a hook for every attempt, connection reuse across
  threads and forked workers, and the [async client](https://calmlens.com/docs/sdk/python/reference#async-client).

## Testing

`MockCalmLensServerClient` from `calmlens.testing` is the real client with an in-memory API behind it,
for offline tests. Its `generate_test_text_code`, `paint_test_image` and `generate_media_test_code` make signed test inputs that the real API answers with the scenario you choose, using your project's test
input key. Submit a text code as
the whole text and a test image as the whole upload. See
[Python testing](https://calmlens.com/docs/sdk/python/testing).

## Command-line tool

Use the standalone [CalmLens CLI](https://calmlens.com/docs/guides/local-development) to forward signed
webhook events to your machine and trigger test uploads.

## Links

- [Documentation](https://calmlens.com/docs/sdk/python)
- [SDK reference](https://calmlens.com/docs/sdk/python/reference)
- [API reference](https://calmlens.com/docs/api)
- [Changelog](https://github.com/CalmLens/sdks/blob/main/python/CHANGELOG.md)
- [License (MIT)](https://github.com/CalmLens/sdks/blob/main/python/LICENSE)
