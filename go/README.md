# CalmLens Go SDK

Go client for the [CalmLens](https://calmlens.com) content moderation and delivery API. It requires Go 1.25 or later and uses only the standard library. The minimum Go version rises only in a minor release, and never past the oldest Go release the Go team still supports.

## Installation

```sh
go get calmlens.com/go/calmlens@latest
```

| Package        | Import path                                | Use                                                      |
| -------------- | ------------------------------------------ | -------------------------------------------------------- |
| `calmlens`     | `calmlens.com/go/calmlens`              | The server client, webhook verification and CDN helpers. |
| `calmlenstest` | `calmlens.com/go/calmlens/calmlenstest` | An in-memory mock client for offline tests.              |

Versions follow semantic versioning: see [Versioning and support](https://calmlens.com/docs/sdk#versioning-and-support).

## Quick start

Create an API key and copy your project ID as described in [Authentication](https://calmlens.com/docs/guides/authentication), and keep them on your server.

```go
package main

import (
	"context"
	"fmt"
	"log"
	"os"

	"calmlens.com/go/calmlens"
)

func main() {
	client, err := calmlens.NewServerClient(calmlens.Options{
		APIKey:    os.Getenv("CALMLENS_API_KEY"),
		ProjectID: os.Getenv("CALMLENS_PROJECT_ID"),
	})
	if err != nil {
		log.Fatal(err)
	}
	asset, err := client.Text.Classify(context.Background(), calmlens.ClassifyTextOptions{
		Text:       "Great photo!",
		ExternalID: calmlens.Ptr("comment-42"),
	})
	if err != nil {
		log.Fatal(err)
	}
	var decision calmlens.ModerationDecision
	if asset.Classification.Moderation.Decision != nil {
		decision = *asset.Classification.Moderation.Decision
	}
	switch decision {
	case calmlens.ModerationDecisionAllowed:
		fmt.Println("publish")
	case calmlens.ModerationDecisionLimited:
		fmt.Println("publish with reduced reach")
	case calmlens.ModerationDecisionAgeRestricted:
		fmt.Println("publish behind your age check")
	default:
		fmt.Println("don't show it") // pending, blocked, purged or a status added later
	}
}
```

| `Decision`                                                                | What to do                                                 |
| ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `calmlens.ModerationDecisionAllowed`                                      | Publish normally.                                          |
| `calmlens.ModerationDecisionLimited`                                      | Publish, but keep it out of recommendations and trending.  |
| `calmlens.ModerationDecisionAgeRestricted`                                | Show it only to viewers your app has confirmed may see it. |
| `nil`: pending                                                            | Wait for the decision before showing it.                   |
| `calmlens.ModerationDecisionBlocked`, `calmlens.ModerationDecisionPurged` | Don't show it.                                             |

Jurisdiction rules can make the outcome stricter for viewers in some countries: serve the content through CalmLens URLs with the viewer's region ([Viewer region](https://calmlens.com/docs/guides/jurisdiction-rules#viewer-region)), or apply `classification.moderation.regions` when you serve your own copies ([Self-hosted content](https://calmlens.com/docs/guides/jurisdiction-rules#self-hosted-content)).

Treat a status you don't recognise as not allowed. `Assets.Create` queues processing, while `Assets.Classify` and `Text.Classify` wait for the decision; every network method takes a `context.Context` and returns a `*calmlens.Error` on failure.

## What you can do

- [Moderate text, images, audio, video and websites](https://calmlens.com/docs/sdk/go#moderate-content), and [wait for a decision](https://calmlens.com/docs/sdk/go/reference#queued-uploads-and-decisions) or receive it by [webhook](https://calmlens.com/docs/guides/webhooks).
- [Stream large uploads](https://calmlens.com/docs/sdk/go/reference#content-sources) from an `io.Reader`, send content over 8 MiB in resumable [multipart uploads](https://calmlens.com/docs/sdk/go/reference#multipart-uploads) automatically and apply [uploaders](https://calmlens.com/docs/sdk/go/reference#client-tokens).
- [Read typed classification results](https://calmlens.com/docs/sdk/go/reference#classification-results), including categories, qualifiers and fields added after your SDK version.
- [Moderate replies in their conversation](https://calmlens.com/docs/sdk/go/reference#conversation-context).
- Find an asset by its external ID with `Assets.RetrieveByExternalID`, and send one your users report to the [human review queue](https://calmlens.com/docs/sdk/go/reference#send-an-asset-for-human-review) with `Assets.RequestReview`.
- Manage assets, [folders](https://calmlens.com/docs/sdk/go/reference#folders), authors (their strikes and statuses, and a reader's discussions `Profile`), [hash lists](https://calmlens.com/docs/sdk/go/reference#hash-lists) and [lenses](https://calmlens.com/docs/sdk/go/reference#lenses), with [pagination iterators](https://calmlens.com/docs/sdk/go/reference#pagination).
- Run CalmLens Discussions from your server: `Discussions.Import` to bring posts over from another discussion system, `Threads` and `Posts`, manage authors (`Authors.Export`, `Authors.DeleteAvatar`, `Authors.UpdateProfile`, `Authors.EndSessions`, `Authors.Delete`), and sign scoped [client tokens](https://calmlens.com/docs/sdk/go/reference#client-tokens) with `ClientTokens.Sign` for browsers and apps (media picker `Read`, browser `Upload`, and Discussions SSO `Author`).
- Declare configuration as data, so deploys can send it every time: `Uploaders` (`List`, `ListAll`, `Retrieve`, `Create`, `Update`, `Ensure`, `Delete`) manages uploaders, `Projects` (`RetrieveSettings`, `ReplaceSettings`, `UpdateSettings`) reads, replaces and updates the project's settings (including web origins, native apps, discussions, human check and theme), and `MetadataFields` (`List`, `Retrieve`, `Create`, `Update`, `Ensure`, `Delete`) manages its metadata fields. Send the `Revision` you read to refuse a change made since; unchanged configuration keeps its revision. Use a thread namespace to keep discussions with the same key separate.
- [Poll the project event feed](https://calmlens.com/docs/sdk/go/reference#events-feed) and decode each event's typed facts.
- [Verify webhook deliveries](https://calmlens.com/docs/sdk/go/reference#webhooks) with `net/http`, chi or gin.
- [Deliver content from the CDN](https://calmlens.com/docs/sdk/go/reference#cdn) with signed URLs, lenses, image transforms and [viewer claims](https://calmlens.com/docs/sdk/go/reference#viewer-claims).
- Serve assets from hostnames of your own with `Domains` (`List`, `ListAll`, `Create`, `Retrieve`, `Update`, `Delete`): add the returned `DNSRecord` at your DNS provider, and a domain becomes `active` once it points at CalmLens and its certificate is issued.
- [Share a folder or a set of files](https://calmlens.com/docs/guides/shared-pages) as a moderated page with `SharedPages`, with an expiry, a password and downloads you control.
- Rely on [safe automatic retries and idempotency keys](https://calmlens.com/docs/sdk/go/reference#retries-and-idempotency), [configurable timeouts](https://calmlens.com/docs/sdk/go/reference#client-options) and [per-call deadlines](https://calmlens.com/docs/sdk/go/reference#per-call-options) and [structured errors](https://calmlens.com/docs/sdk/go/reference#errors).
- Forward webhooks during local development with the [CalmLens CLI](https://calmlens.com/docs/guides/local-development).

## Testing

The `calmlenstest` package runs the real client over an in-memory backend, with simulated moderation decisions, recorded requests and queued failures. To test against a real project, `GenerateTestTextCode`, `PaintTestImage` and `GenerateMediaTestCode` sign test inputs with the project's test input key from the portal. See [Go testing](https://calmlens.com/docs/sdk/go/testing).

## Links

- [Documentation](https://calmlens.com/docs/sdk/go)
- [Go SDK reference](https://calmlens.com/docs/sdk/go/reference)
- [API reference](https://calmlens.com/docs/api)
- [Changelog](https://github.com/CalmLens/sdks/blob/main/go/CHANGELOG.md)
- [License](https://github.com/CalmLens/sdks/blob/main/go/LICENSE)
