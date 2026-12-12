# CalmLens Ruby SDK

Ruby 3.3+ server-side client for [CalmLens](https://calmlens.com) content moderation, uploads, events, webhooks and CDN delivery.

## Installation

```sh
gem install calmlens
```

Or add it to your Gemfile:

```ruby
gem "calmlens"
```

The gem has no runtime dependencies: it uses only the standard library (Net::HTTP, JSON, OpenSSL). It ships YARD documentation and RBS signatures in `sig/`, so Steep and other RBS tools can check your calls and the fields you read.

Versions follow semantic versioning: see [Versioning and support](https://calmlens.com/docs/sdk#versioning-and-support).

## Quick start

Create an API key and copy your project ID in the CalmLens portal, and keep both on your server.

```ruby
require 'calmlens'

# Reads CALMLENS_API_KEY and CALMLENS_PROJECT_ID from the environment.
client = CalmLens::ServerClient.new

# Classify text and wait for the decision.
asset = client.text.classify(text: 'Great photo!', external_id: 'comment-42')

# Upload a file and queue processing, then wait for its decision.
queued = File.open('photo.jpg', 'rb') do |file|
  client.assets.create(name: 'photo.jpg', content: {data: file, type: 'image/jpeg'})
end
decided = client.assets.wait_for_decision(queued.id, timeout: 30)

if %w[allowed limited].include?(decided.classification.moderation.decision)
  puts "Show #{decided.id}"
end

client.close
```

Methods take the ID they act on first and their options as snake_case keywords. Results are read-only objects with snake_case readers; `[]`, `dig`, `to_h` and pattern matching also work, and `last_response.request_id` identifies the request.

`asset.classification.moderation.decision` decides what to do with the content:

| Status           | What to do                                                                           |
| ---------------- | ------------------------------------------------------------------------------------ |
| `nil`            | Not decided yet. Wait, poll or listen for a webhook.                                 |
| `allowed`        | Show it to everyone.                                                                 |
| `limited`        | Show it, but reduce its reach, such as keeping it out of recommendations.            |
| `age-restricted` | Show it only behind your own age check, with `viewer_claims: {age_confirmed: true}`. |
| `blocked`        | Don't show it. The content is kept but not delivered.                                |
| `purged`         | Don't show it. The content was deleted.                                              |

Jurisdiction rules can make the outcome stricter for viewers in some countries: serve the content through CalmLens URLs with the viewer's region ([Viewer region](https://calmlens.com/docs/guides/jurisdiction-rules#viewer-region)), or apply `classification.moderation.regions` when you serve your own copies ([Self-hosted content](https://calmlens.com/docs/guides/jurisdiction-rules#self-hosted-content)).

New statuses and fields may appear in later API versions. The SDK returns them unchanged, so treat a status you don't recognise as not ready.

## What you can do

- [Moderate text, images, documents, audio, video and websites](https://calmlens.com/docs/sdk/ruby#moderate-content), and [read classification results](https://calmlens.com/docs/guides/classification-results).
- [Wait for a queued decision](https://calmlens.com/docs/sdk/ruby#waiting-for-a-decision) or [receive it by webhook](https://calmlens.com/docs/guides/webhooks).
- [Stream uploads from any IO](https://calmlens.com/docs/sdk/ruby/reference#upload-content). Content larger than `part_size_bytes:` (8 MiB) that can be read again, such as a String or a File, goes in [parts](https://calmlens.com/docs/guides/multipart-uploads) automatically, each retried on its own and resumable with the same idempotency key.
- [Moderate replies with their conversation](https://calmlens.com/docs/sdk/ruby/reference#conversation-context).
- [Sign upload tokens for browser uploads](https://calmlens.com/docs/sdk/ruby/reference#upload-tokens) through [uploaders](https://calmlens.com/docs/guides/uploaders).
- [Record reviewer decisions](https://calmlens.com/docs/sdk/ruby/reference#reviewer-decisions).
- [Serve content from the CDN](https://calmlens.com/docs/sdk/ruby#cdn-methods), with [lenses, transforms and signed URLs](https://calmlens.com/docs/sdk/ruby/reference#cdn-urls) and [age-restricted delivery](https://calmlens.com/docs/guides/delivering-assets#age-restricted-assets).
- [Organise assets in folders](https://calmlens.com/docs/sdk/ruby/reference#folders), [search them](https://calmlens.com/docs/guides/search) and [page through lists](https://calmlens.com/docs/sdk/ruby#pagination) with `auto_paging_each`.
- Track the authors your uploads name with `author_id`: `authors` (`list`, `retrieve`, `update`, `delete`) gives each one's strikes and lets you watch, suspend, ban or reinstate them, and `authors.list_signals` lists the bot and spam signals CalmLens recorded on one. A reader of CalmLens Comments is an author too, with a `profile`: `authors.export` gives everything CalmLens holds about them, `authors.delete_avatar` removes their picture, `authors.update_profile` turns their reply emails on or off, `authors.end_sessions` signs them out everywhere and `authors.delete` erases them.
- See what each site brings in: `sites.list_assets`, `sites.list_authors` and `sites.list_uploaders`, or `site_id:` on `assets.list`, `assets.search`, `authors.list` and `uploaders.list`.
- Run CalmLens Comments on your sites: `sites` (`list`, `create`, `retrieve`, `update`, `delete`, `import_comments`), `sites.create_picker_token` gives the media picker on a site's pages a short-lived, read-only token instead of an API key, `comment_threads` and `comments` (`list`, `retrieve`, `update`) moderate threads and comments, `comments.list` with `author_id:` lists one reader's comments, and `commenter_tokens.sign` signs your users in.
- Serve the project's assets from hostnames of your own: `domains` (`list`, `create`, `retrieve`, `update`, `delete`) adds custom domains and gives each one's DNS record and status.
- [Match images against hash lists](https://calmlens.com/docs/sdk/ruby/reference#hash-lists).
- Keep [uploaders](https://calmlens.com/docs/guides/uploaders), project settings and metadata fields in your code: `uploaders` (`list`, `ensure`, `delete`), `project_settings` (`get`, `patch`, `update`) and `metadata_fields` (`list`, `ensure`, `delete`). Each uploader belongs to one of the project's sites (`site_id:`). `ensure` and `update` create or replace by key or ID, `patch` changes only the settings you send, and the `revision` you read refuses a change made since.
- [Read the events feed](https://calmlens.com/docs/sdk/ruby#pagination) and [verify webhooks in Rails or Rack](https://calmlens.com/docs/sdk/ruby#webhooks).
- [Handle errors](https://calmlens.com/docs/sdk/ruby/reference#errors) with automatic [retries, timeouts and idempotency keys](https://calmlens.com/docs/sdk/ruby/reference#retries-and-timeouts).
- [Log requests and record metrics](https://calmlens.com/docs/sdk/ruby/reference#logging-and-metrics), and [call endpoints this version has no method for](https://calmlens.com/docs/sdk/ruby/reference#custom-requests).
- [Type-check your code with RBS signatures](https://calmlens.com/docs/sdk/ruby/reference#types).

Every method is listed in the [Ruby SDK documentation](https://calmlens.com/docs/sdk/ruby#methods).

## Testing

`CalmLens::MockServerClient` from `calmlens/testing` runs the real client against an in-memory stand-in for the API and CDN, so you can test your integration offline. See [Ruby testing](https://calmlens.com/docs/sdk/ruby/testing).

`CalmLens::TestInputs` signs test inputs with your project's test input key from the portal: `generate_text_code` turns a scenario, preset or signal into a text code, `paint_image` paints it as a test image, and `generate_media_code` gives a phrase for audio and video, so the real API returns the scenario you declared. Submit a text code as the whole text and a test image as the whole upload.

## Links

- [Documentation](https://calmlens.com/docs/sdk/ruby)
- [SDK reference](https://calmlens.com/docs/sdk/ruby/reference)
- [API reference](https://calmlens.com/docs/api)
- [Changelog](https://github.com/CalmLens/sdks/blob/main/ruby/CHANGELOG.md)
- [License (MIT)](https://github.com/CalmLens/sdks/blob/main/ruby/LICENSE)
