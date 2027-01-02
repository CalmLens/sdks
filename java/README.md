# CalmLens Java SDK

A thread-safe Java 17+ client for [CalmLens](https://calmlens.com) moderation, storage, events, webhooks and CDN delivery, with immutable request params, typed response models and an asynchronous form.

## Installation

The SDK is published to the CalmLens Maven repository, `https://maven.calmlens.com`. With Maven, add the repository and the dependency to your `pom.xml`:

```xml
<repositories>
  <repository>
    <id>calmlens</id>
    <url>https://maven.calmlens.com</url>
  </repository>
</repositories>

<dependencies>
  <dependency>
    <groupId>com.calmlens</groupId>
    <artifactId>calmlens-sdk</artifactId>
    <version>0.81.0</version>
  </dependency>
</dependencies>
```

With Gradle, in the Kotlin or Groovy DSL:

```kotlin
repositories {
    mavenCentral()
    maven {
        url = uri("https://maven.calmlens.com")
        content { includeGroup("com.calmlens") }
    }
}

dependencies {
    implementation("com.calmlens:calmlens-sdk:0.81.0")
}
```

Every release is signed with GPG, with a `.asc` signature next to each file.

The JAR is the module `com.calmlens` (`requires com.calmlens;`). It needs Java 17 or later; its one runtime dependency is Gson, and its nullness annotations are JSpecify's.

Versions follow semantic versioning: see [Versioning and support](https://calmlens.com/docs/sdk#versioning-and-support).

## Packages

| Package                  | Contents                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `com.calmlens`           | `CalmLensServerClient`, its asynchronous form, `RequestOptions` and the transport             |
| `com.calmlens.params`    | Request params, made with their builders                                                      |
| `com.calmlens.models`    | Response models and enums                                                                     |
| `com.calmlens.exception` | `CalmLensException` and a subclass for each kind of failure                                   |
| `com.calmlens.testing`   | `MockCalmLensServerClient`, the real client in front of an in-memory CalmLens, and test inputs |

## Quick start

Keep your API key on your server. Create one client, share it across threads and close it on shutdown. `fromEnv()` reads `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` and, optionally, `CALMLENS_BASE_URL`.

```java
import com.calmlens.CalmLensServerClient;
import com.calmlens.models.*;
import com.calmlens.params.*;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;

try (var client = new CalmLensServerClient(
    System.getenv("CALMLENS_API_KEY"),
    System.getenv("CALMLENS_PROJECT_ID"))) {
  Asset asset = client.text().classify("Hello world");
  if (asset.getClassification().getModeration().getDecision().orElse(null) == AssetModerationDecision.ALLOWED)
    System.out.println(asset.getId());

  Asset queued = client.assets().create(AssetCreateParams.builder()
      .setName("photo.jpg")
      .setContent(Content.file(Path.of("photo.jpg"), "image/jpeg"))
      .setExternalId("post-42")
      .setTags(List.of("posts"))
      .setVisibility(Visibility.PRIVATE)
      .build());
  Asset decided = client.assets().waitForDecision(queued.getId(), Duration.ofSeconds(30));
  client.assets().update(decided.getId(), AssetUpdateParams.builder().clearExternalId().build());
}
```

`assets().create` queues processing; `assets().classify` and `text().classify` wait for the decision. `waitForDecision` returns once the asset is settled: its `getClassification().getStatus()` is `COMPLETED` or `FAILED`. Webhooks report queued decisions without polling.

Act on `asset.getClassification().getModeration().getDecision()`:

| Decision         | What to do                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `ALLOWED`        | Show it                                                                                   |
| `LIMITED`        | Show it, but keep it out of recommendations, trending and notifications                   |
| `AGE_RESTRICTED` | Show it only after your own age check, with `ViewerClaims.builder().setAgeConfirmed(true)` |
| `BLOCKED`        | Don't show it                                                                             |
| `PURGED`         | Don't show it; the content has been removed                                               |
| Empty            | Not decided yet: wait for a webhook or `waitForDecision`                                  |
| `UNKNOWN`        | A decision added after your SDK version: treat it as not allowed                          |

Jurisdiction rules can make the outcome stricter for viewers in some countries: serve the content through CalmLens URLs with the viewer's region ([Viewer region](https://calmlens.com/docs/guides/jurisdiction-rules#viewer-region)), or apply `classification.moderation.regions` when you serve your own copies ([Self-hosted content](https://calmlens.com/docs/guides/jurisdiction-rules#self-hosted-content)).

Every method also takes a `RequestOptions` as its last argument, for one call's timeout, retries, idempotency key, headers and extra query or body fields. `client.async()` has the same methods, each returning a `CompletableFuture`.

## What you can do

- [Classify text, images, audio, video and websites](https://calmlens.com/docs/guides/classifying-assets), synchronously or queued, and [read the results](https://calmlens.com/docs/guides/classification-results).
- [Upload files and streams](https://calmlens.com/docs/sdk/java/reference#uploads) without holding them in memory. Content larger than `partSizeBytes` (8 MiB by default) goes in [parts](https://calmlens.com/docs/sdk/java/reference#multipart-uploads) automatically, each retried on its own and resumable with the same idempotency key, and every upload uses [idempotent retries](https://calmlens.com/docs/sdk/java/reference#idempotency-keys).
- Moderate several pieces of content together as one [bundle](https://calmlens.com/docs/guides/bundles), such as a post's text and photos, with one decision: `assets().createBundle` creates the bundle, uploads each sub-asset into it and completes it, or do each step yourself with `assets().create` (type `BUNDLE`, then each sub-asset with its `parentId`) and `assets().completeBundle`.
- [Moderate replies in context](https://calmlens.com/docs/sdk/java/reference#conversation-context) with the earlier posts of a conversation.
- Turn on [optional analyses](https://calmlens.com/docs/sdk/java/reference#optional-analyses) such as [OCR](https://calmlens.com/docs/guides/ocr).
- [Manage assets](https://calmlens.com/docs/sdk/java/reference#assets): update, move, retry, record reviewer decisions, remove content, delete and [batch operations](https://calmlens.com/docs/sdk/java/reference#batch-operations).
- [Search](https://calmlens.com/docs/guides/search), list and [page through](https://calmlens.com/docs/sdk/java/reference#pagination) assets, [folders](https://calmlens.com/docs/sdk/java/reference#folders), hash lists, policies, lenses and the [events feed](https://calmlens.com/docs/api/events#reading-the-feed), sorted with `sort` or item by item with an `iterate` method.
- Block or flag known images with [hash lists](https://calmlens.com/docs/sdk/java/reference#hash-lists).
- Keep track of who uploads: `authors()` lists the authors your uploads name with their strikes, and `update` watches, suspends, bans or reinstates one.
- Configure web origins, native access and discussions with `projects().retrieveSettings()` and `projects().updateSettings(...)`, and `discussions().importPosts(...)` to import discussions. Thread keys are unique within a project and namespace.
- Serve assets from hostnames of your own: `domains()` adds, lists (`list` or `iterate`), updates and deletes the project's custom domains. Add a new domain's `verificationRecord` (TXT) and `dnsRecord` (CNAME) at your DNS provider; it becomes `active` once both are found and its certificate is issued.
- [Share a folder or a set of files](https://calmlens.com/docs/guides/shared-pages) as a moderated page with `sharedPages()`, with an expiry, a password and downloads you control.
- [Manage the organisation's moderation policies](https://calmlens.com/docs/sdk/java/reference#policies) and choose the one the project uses.
- Keep a project's configuration in code: `uploaders()` (`list`, `iterate`, `ensure` by key and `delete`; browser uploads use the project’s origins), `projects()` (`retrieveSettings`, `replaceSettings` and `updateSettings`) and `metadataFields()` (`list`, `ensure` by ID and `delete`). Send the `revision` you read to refuse a change made since.
- Sign [client tokens](https://calmlens.com/docs/sdk/java/reference#client-tokens) with `clientTokens().sign(...)` for scoped browser/app read, upload (through [uploaders](https://calmlens.com/docs/guides/uploaders)), and author sign-in access.
- [Verify and parse webhooks](https://calmlens.com/docs/sdk/java/reference#webhooks) in Spring or servlets.
- [Deliver content through the CDN](https://calmlens.com/docs/sdk/java/reference#cdn): build URLs, stream content, sign URLs, apply and manage [lenses and transforms](https://calmlens.com/docs/sdk/java/reference#transforms) and pass [viewer claims](https://calmlens.com/docs/sdk/java/reference#viewer-claims).
- Handle [errors](https://calmlens.com/docs/sdk/java/reference#errors) by exception class or stable code, and tune [retries and timeouts](https://calmlens.com/docs/sdk/java/reference#retries-and-timeouts).
- Read each result's request ID with `getLastResponse()`, log requests with `CALMLENS_LOG` or a `System.Logger`, watch every attempt with a `RequestListener`, and call API paths the SDK has no method for yet with `client.request(...)`.

## Testing

`MockCalmLensServerClient` runs the real client against an in-memory CalmLens, so tests can upload, decide, list events and serve content offline. To test against a real project, `TestInputs.generateTestTextCode`, `TestInputs.paintTestImage` and `TestInputs.generateMediaTestCode` sign test inputs with the project's test input key from the portal. See [Java testing](https://calmlens.com/docs/sdk/java/testing).

## Links

- [Documentation](https://calmlens.com/docs/sdk/java)
- [Java SDK reference](https://calmlens.com/docs/sdk/java/reference)
- [API reference](https://calmlens.com/docs/api)
- [Changelog](https://github.com/CalmLens/sdks/blob/main/java/CHANGELOG.md)
- [License](https://github.com/CalmLens/sdks/blob/main/java/LICENSE)
