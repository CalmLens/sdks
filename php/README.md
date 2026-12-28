# CalmLens PHP SDK

Server-side PHP client for [CalmLens](https://calmlens.com) content moderation, storage and CDN
delivery. It sends requests with any PSR-18 HTTP client, such as Guzzle, and takes PSR-7 streams.

It requires PHP 8.2 or later. Run a PHP release with the PHP2Shell fixes (CVE-2026-109618,
CVE-2026-109619): 8.2.35, 8.3.36, 8.4.27, 8.5.12 or later, or a distribution build that backports them.

## Installation

```bash
composer require calmlens/sdk guzzlehttp/guzzle
```

The SDK works with Guzzle 7 and 8. To pin Guzzle 7, require it in the same command
(`composer require calmlens/sdk guzzlehttp/guzzle:^7.9`): the SDK alone installs the PSR-7 release
Guzzle 8 uses, so adding Guzzle 7 afterwards needs `composer require guzzlehttp/guzzle:^7.9 -W` to
let Composer change it.

The client reads `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` and `CALMLENS_BASE_URL` when you
don't pass them. It finds an installed PSR-18 client, or takes one as `httpClient`. With Guzzle, the
client's `timeout`, `connectTimeout` and `uploadTimeout` apply to each attempt; configure another
client's timeouts on that client. The SDK never follows redirects, which could send your API key
elsewhere: it turns them off in Guzzle and Symfony HttpClient, so configure any other client not to
follow them.

The
[Laravel comment board](https://github.com/CalmLens/sdks/tree/main/examples/comment-board-laravel)
and [Chirp](https://github.com/CalmLens/sdks/tree/main/examples/chirp-php), a short-post app with
images, age-restricted media and webhooks, run directly from this repository and include tests.

Versions follow semantic versioning: see [Versioning and support](https://calmlens.com/docs/sdk#versioning-and-support).

## Quick start

```php
require 'vendor/autoload.php';

use CalmLens\Model\Moderation;

$client = new CalmLens\ServerClient(
    apiKey: (string) getenv('CALMLENS_API_KEY'),
    projectId: (string) getenv('CALMLENS_PROJECT_ID'),
);
$asset = $client->text->classify(['text' => 'Hello world']);
// null until decided, then allowed, limited, age-restricted, blocked or purged. Treat any other value as not ready.
if (in_array($asset->classification->moderation->decision, [Moderation::DECISION_ALLOWED, Moderation::DECISION_LIMITED], true)) {
    // Publish the comment.
}
```

Keep API keys on the server, and reuse a client within a request or worker. Methods take an
array of params with camelCase keys, and request options such as an `idempotencyKey` or `timeout`
as a second array. A `deadlineMs` request option bounds the whole call: every attempt, the waits
between retries and `assets->waitForDecision()`'s checks. Results are objects in `CalmLens\Model`, such as `Asset` and `Event`: read a
field as a property (`$asset->classification->status`) or an array key, or the whole object with
`toArray()`. Enumerated values are class constants, such as `Moderation::DECISION_BLOCKED`, and lists
are `Collection` pages whose `autoPagingIterator()` yields every item. The docblocks type every
field and param for PHPStan.

| Decision         | What to do                                                                   |
| ---------------- | ---------------------------------------------------------------------------- |
| `null`           | Not decided yet: keep it unpublished; wait with a webhook or `assets->waitForDecision()`. |
| `allowed`        | Publish it.                                                                  |
| `limited`        | Publish it, with reduced reach (out of recommendations and notifications).   |
| `age-restricted` | Show it only to viewers your app has decided may see age-restricted content. |
| `blocked`        | Don't show it.                                                               |
| `purged`         | Don't show it; its content has been deleted.                                 |

Jurisdiction rules can make the outcome stricter for viewers in some countries: serve the content through CalmLens URLs with the viewer's region ([Viewer region](https://calmlens.com/docs/guides/jurisdiction-rules#viewer-region)), or apply `classification.moderation.regions` when you serve your own copies ([Self-hosted content](https://calmlens.com/docs/guides/jurisdiction-rules#self-hosted-content)).

An asset is settled once `classification.status` is `completed` or `failed`; while it is `queued` or
`processing`, keep it unpublished. A failed classification is not a decision to allow.

## What you can do

- [Classify text and upload files](https://calmlens.com/docs/sdk/php#moderate-content), from strings,
  PHP stream resources or PSR-7 streams, including
  [multipart uploads](https://calmlens.com/docs/sdk/php/reference#multipart-uploads), which the
  SDK sends for you in parts for content larger than `partSizeBytes` (8 MiB) and resumes with the same
  `idempotencyKey`, and
  [conversation context](https://calmlens.com/docs/sdk/php/reference#conversation-context).
- [Wait for queued decisions](https://calmlens.com/docs/sdk/php#waiting-for-a-decision) and
  [read classification results](https://calmlens.com/docs/guides/classification-results).
- [Record reviewer decisions and run batch operations](https://calmlens.com/docs/sdk/php/reference#moderation-results).
- [Manage assets, folders, authors and hash lists](https://calmlens.com/docs/sdk/php#methods), with
  [hash list details](https://calmlens.com/docs/sdk/php/reference#hash-lists).
- [Manage moderation policies](https://calmlens.com/docs/sdk/php/reference#policies) and choose the one the project uses.
- [Manage configuration in code](https://calmlens.com/docs/guides/configuration-as-code), each change guarded by a revision:
  `uploaders->list`, `each`, `ensure` and `delete`, `projects->retrieveSettings`, `replaceSettings` and `updateSettings`,
  and `metadataFields->list`, `ensure` and `delete`.
- Import discussions with `$client->discussions->import`. Use a thread namespace to keep discussions with the same key separate.
- Let editors pick from the project's library in the media picker without an API key in the browser.
  `$client->clientTokens->sign(['read' => ['folderId' => ..., 'accept' => 'image,.pdf']])`
  signs a short-lived, read-only `clct_…` token locally with no network request.
- [Page through lists and the events feed](https://calmlens.com/docs/sdk/php/reference#pagination-and-filters),
  with [filters](https://calmlens.com/docs/guides/pagination-and-filtering).
- [Build CDN URLs, sign URLs and stream content](https://calmlens.com/docs/sdk/php/reference#cdn-urls-and-transforms),
  with [viewer claims](https://calmlens.com/docs/sdk/php/reference#viewer-claims) for age-restricted
  content and [named lenses](https://calmlens.com/docs/sdk/php/reference#lenses).
- [Share a folder or a set of files](https://calmlens.com/docs/guides/shared-pages) as a moderated page with `sharedPages`, with an expiry, a password and downloads you control,
- [Verify and parse webhooks](https://calmlens.com/docs/sdk/php/reference#webhooks); see also the
  [webhooks guide](https://calmlens.com/docs/guides/webhooks).
- [Sign client tokens](https://calmlens.com/docs/sdk/php/reference#client-tokens) for
  [uploaders](https://calmlens.com/docs/guides/uploaders), the media picker, and discussions.
- [Handle errors](https://calmlens.com/docs/sdk/php/reference#errors) with typed exceptions and
  [automatic retries](https://calmlens.com/docs/sdk/php/reference#retries-and-idempotency).
- [Configure timeouts, retries and the HTTP client](https://calmlens.com/docs/sdk/php/reference#client-settings).

## Testing

`CalmLens\Testing\MockServerClient` runs the real client against an in-memory CalmLens, and
`MockTransport` replays queued responses. `CalmLens\Testing\TestInputs` signs text codes, test images and media
phrases with your project's test input key, so the real API returns a chosen scenario. Submit a text code as the whole text and a test image as the whole
upload. See [PHP testing](https://calmlens.com/docs/sdk/php/testing).

## Links

- [Documentation](https://calmlens.com/docs/sdk/php)
- [SDK reference](https://calmlens.com/docs/sdk/php/reference)
- [API reference](https://calmlens.com/docs/api)
- [Changelog](https://github.com/CalmLens/sdks/blob/main/php/CHANGELOG.md)
- [License](https://github.com/CalmLens/sdks/blob/main/php/LICENSE)
