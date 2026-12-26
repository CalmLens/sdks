//! The in-memory mock behind `MockServerClient::in_memory`.
mod common;
use calmlens::{models::*, testing::*, ErrorCode};
use futures_util::TryStreamExt;
use serde_json::json;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, Mutex,
};

/// Deterministic IDs (`asset_00000000000000000001`, `rev_00000000000000000002`, ...) and a clock that advances 1 ms per call.
fn options() -> MockOptions {
    let ids = Arc::new(AtomicU64::new(0));
    let clock = Arc::new(AtomicU64::new(1_000));
    MockOptions::new()
        .create_id(move |prefix| format!("{prefix}_{:020}", ids.fetch_add(1, Ordering::SeqCst) + 1))
        .now(move || clock.fetch_add(1, Ordering::SeqCst))
}
fn kept(name: &str, bytes: &'static [u8]) -> SubmitAsset {
    SubmitAsset::new(name, Content::bytes(bytes, "image/png"))
        .processing_options(ProcessingOptions::new().retain_content(true))
}
fn named(name: &str) -> SubmitAsset {
    SubmitAsset::new(name, Content::text(name))
}
/// limit applies to the mock's answers as to the API's.
#[tokio::test]
async fn applies_the_upload_timeout_and_response_size_limit() {
    let mock = MockServerClient::in_memory(
        options()
            .upload_timeout(std::time::Duration::from_secs(90))
            .max_response_bytes(64),
    )
    .unwrap();
    let error = mock.assets().create(named("note")).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ResponseTooLarge);
}
/// The mock client reports each attempt to the `on_attempt` hook under the real operation
/// names, and sends the `app_info` in its user agent, so request logging can be tested offline.
#[tokio::test]
async fn reports_attempts_and_app_info_like_the_real_client() {
    let attempts: Arc<std::sync::Mutex<Vec<calmlens::AttemptEvent>>> = Arc::default();
    let seen = attempts.clone();
    let mock = MockServerClient::in_memory(
        options()
            .app_info("gallery", Some("1.2.0"), None)
            .on_attempt(move |event| seen.lock().unwrap().push(event.clone())),
    )
    .unwrap();
    mock.text()
        .classify(ClassifyText::new("hello"))
        .await
        .unwrap();
    mock.assets().classify(kept("a.png", b"png")).await.unwrap();
    let missing = RetrieveAsset::new("asset_00000000000000000099");
    mock.assets().retrieve(missing).await.unwrap_err();
    let attempts = attempts.lock().unwrap();
    let operations: Vec<_> = attempts.iter().map(|event| event.operation).collect();
    assert_eq!(
        operations,
        [
            Some("text.classify"),
            Some("assets.classify"),
            Some("assets.retrieve")
        ]
    );
    assert_eq!(attempts[0].status, Some(http::StatusCode::OK));
    assert_eq!(attempts[0].error_code, None);
    assert_eq!(attempts[2].error_code, Some(ErrorCode::AssetNotFound));
    assert_eq!(attempts[2].attempt, 1);
    let user_agent = mock.last_request().unwrap().headers["user-agent"].clone();
    assert!(user_agent.ends_with(" gallery/1.2.0"), "{user_agent}");
}
/// The shared scenarios cover the statuses, recorded review, events and delivery a decision
/// gives; these are the test hook's own: a user's decision settling no queued review, and the
/// refusal of an unknown asset.
#[tokio::test]
async fn decide_records_a_users_decision_and_refuses_unknown_assets() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let created = mock.assets().create(kept("a.png", b"png")).await.unwrap();
    assert_eq!(created.id, "asset_00000000000000000001");
    let asset = mock
        .decide(&created.id, AssetModerationDecision::Blocked)
        .unwrap();
    let decided = asset.classification.moderation.history.last().unwrap();
    assert_eq!(
        (
            &decided.entry_type,
            &decided.actor.actor_type,
            &decided.decision,
            decided.applied,
            &decided.review_id
        ),
        (
            &AssetHistoryEntryType::Decided,
            &ActorType::User,
            &Some(AssetModerationDecision::Blocked),
            Some(true),
            &None
        )
    );
    assert_eq!(
        mock.decide(
            "asset_00000000000000000000",
            AssetModerationDecision::Allowed
        )
        .unwrap_err()
        .code(),
        &ErrorCode::AssetNotFound
    );
}

/// The shared scenarios cover the content statuses; these are the stored bytes behind them.
#[tokio::test]
async fn storage_keeps_only_kept_content_and_drops_purged_content() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock
        .text()
        .classify(
            ClassifyText::new("hello")
                .processing_options(ProcessingOptions::new().retain_content(false)),
        )
        .await
        .unwrap();
    assert_eq!(asset.asset_type, AssetType::PlaintextDocument);
    assert!(!mock.with_storage(|storage| storage.content.contains_key(&asset.id)));

    let stored = mock.assets().classify(kept("b.png", b"png")).await.unwrap();
    assert_eq!(
        mock.with_storage(|storage| storage.content[&stored.id].bytes()),
        b"png"
    );
    mock.decide(&stored.id, AssetModerationDecision::Blocked)
        .unwrap();
    assert!(mock.with_storage(|storage| storage.content.contains_key(&stored.id)));
    mock.decide(&stored.id, AssetModerationDecision::Purged)
        .unwrap();
    assert!(!mock.with_storage(|storage| storage.content.contains_key(&stored.id)));

    let purging = MockServerClient::in_memory(options().moderate(|_| MockOutcome::Purged)).unwrap();
    let purged = purging
        .assets()
        .classify(kept("e.png", b"png"))
        .await
        .unwrap();
    assert!(!purging.with_storage(|storage| storage.content.contains_key(&purged.id)));
}

/// The shared scenarios cover an empty timeline and opaque cursors; these are the page size
/// bound and a safety hold, which withholds the timeline, every CDN resource (the public
/// placeholder too) and the rendered file and preview a later decision would make.
#[tokio::test]
async fn a_safety_hold_withholds_the_timeline_resources_and_rendering() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let decided = mock.assets().classify(kept("v.png", b"png")).await.unwrap();
    assert_eq!(
        decided
            .content
            .preview
            .as_ref()
            .unwrap()
            .average_color
            .as_deref(),
        Some("#7f7f7f")
    );
    let error = mock
        .assets()
        .list_timeline(ListTimeline::new(decided.id.clone()).page_size(101))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ValidationInvalidRequest);
    assert_eq!(
        (
            &error.details()["issues"][0]["path"],
            &error.details()["issues"][0]["code"]
        ),
        (
            &json!("pageSize"),
            &json!(ErrorCode::ValidationTooBig.as_str())
        )
    );
    let hold = json!({"placedAt": 1, "reason": "suspected-illegal-content", "disposedAt": null});
    mock.with_storage(|storage| {
        storage.assets.get_mut(&decided.id).unwrap()["content"]["safetyHold"] = hold.clone();
    });
    let error = mock
        .assets()
        .list_timeline(ListTimeline::new(decided.id.clone()))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetHeld);
    assert_eq!(error.details().get("hold"), Some(&json!("safety")));
    for resource in [
        CdnResource::Original,
        CdnResource::Rendered,
        CdnResource::Preview,
        CdnResource::Hls,
        CdnResource::Embed,
        CdnResource::Placeholder,
    ] {
        let response = mock
            .cdn()
            .serve(
                CdnRequest::new()
                    .asset_id(decided.id.clone())
                    .resource(resource.clone()),
            )
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 403, "{resource:?}");
        let body: serde_json::Value =
            serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
        assert_eq!(body["code"], "asset/not-available", "{resource:?}");
    }

    let queued = mock
        .assets()
        .create(
            SubmitAsset::new("song.mp3", Content::bytes(&b"mp3"[..], "audio/mpeg"))
                .processing_options(ProcessingOptions::new().retain_content(true)),
        )
        .await
        .unwrap();
    assert_eq!(
        queued.content.rendered.as_ref().map(|r| r.format.as_str()),
        Some("audio/mpeg")
    );
    mock.with_storage(|storage| {
        storage.assets.get_mut(&queued.id).unwrap()["content"]["safetyHold"] = hold.clone();
    });
    let held = mock.complete_processing(&queued.id, None).unwrap();
    assert_eq!(
        held.classification.status,
        AssetClassificationStatus::Completed
    );
    assert_eq!(
        (&held.content.rendered, &held.content.preview),
        (&None, &None)
    );
}

/// The shared scenarios cover a video's embed page and missing stream; this is audio's embed page
/// and stream, a text file's embed page, and blocked content's embed page.
#[tokio::test]
async fn serves_the_embed_page_of_any_asset_and_no_hls_stream_until_it_is_blocked() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let uploaded = mock
        .assets()
        .classify(
            SubmitAsset::new("song.wav", Content::bytes(&b"wav"[..], "audio/wav"))
                .processing_options(
                    ProcessingOptions::new()
                        .retain_content(true)
                        .features(ProcessingFeatures::new().streaming(FeatureOptions::enabled())),
                )
                .visibility(Visibility::Public),
        )
        .await
        .unwrap();
    // Audio is moderated in the background; once allowed, the CDN may deliver it.
    let asset = mock.complete_processing(&uploaded.id, None).unwrap();
    assert_eq!(
        (
            &asset.content.rendered.as_ref().unwrap().kind,
            &asset.content.hls,
            &asset.content.captions
        ),
        (&AssetRenderedKind::Audio, &None, &None)
    );
    let cdn = mock.cdn();
    let serve = |resource: CdnResource| {
        cdn.serve(
            CdnRequest::new()
                .asset_id(asset.id.clone())
                .resource(resource),
        )
    };
    let note = mock
        .assets()
        .classify(
            SubmitAsset::new("note.txt", Content::text("hello"))
                .processing_options(ProcessingOptions::new().retain_content(true))
                .visibility(Visibility::Public),
        )
        .await
        .unwrap();
    for identifier in [&asset.id, &note.id] {
        let embed = cdn
            .serve(
                CdnRequest::new()
                    .asset_id(identifier.clone())
                    .resource(CdnResource::Embed),
            )
            .await
            .unwrap();
        assert_eq!(embed.status().as_u16(), 200, "{identifier}");
        assert_eq!(embed.headers()["content-type"], "text/html; charset=utf-8");
        assert!(embed.bytes().await.unwrap().starts_with(b"<!doctype html>"));
    }
    let stream = serve(CdnResource::Hls).await.unwrap();
    assert_eq!(stream.status().as_u16(), 404);
    let body: serde_json::Value = serde_json::from_slice(&stream.bytes().await.unwrap()).unwrap();
    assert_eq!(body["code"], "asset/no-rendered-version");
    // The mock transcribes nothing, so it serves no captions.
    let captions = serve(CdnResource::Captions).await.unwrap();
    assert_eq!(captions.status().as_u16(), 404);
    let body: serde_json::Value = serde_json::from_slice(&captions.bytes().await.unwrap()).unwrap();
    assert_eq!(body["code"], "asset/no-rendered-version");
    mock.decide(&asset.id, AssetModerationDecision::Blocked)
        .unwrap();
    assert_eq!(
        serve(CdnResource::Embed).await.unwrap().status().as_u16(),
        403
    );
}

/// Uploads send tags in the body (a file's upload form options, a text or URL upload's JSON),
/// never the query, and the asset keeps them. Like the API, the asset doesn't return the processing options it was
/// uploaded with.
#[tokio::test]
async fn uploads_send_tags_and_the_asset_keeps_them() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let tags = vec!["catalogue".to_owned(), "backpacks".to_owned()];
    let raw = mock
        .assets()
        .create(kept("bag.png", b"png").tags(tags.clone()))
        .await
        .unwrap();
    let text = mock
        .text()
        .classify(ClassifyText::new("hello").tags(tags.clone()))
        .await
        .unwrap();
    let linked = mock
        .assets()
        .create(SubmitAsset::from_url("page", "https://example.com/bag").tags(tags.clone()))
        .await
        .unwrap();
    let requests = mock.requests();
    assert_eq!(
        (
            common::upload_form(&requests[0]).0["tags"].clone(),
            requests[1].json().unwrap()["tags"].clone(),
            requests[2].json().unwrap()["tags"].clone()
        ),
        (
            json!(["catalogue", "backpacks"]),
            json!(["catalogue", "backpacks"]),
            json!(["catalogue", "backpacks"])
        )
    );
    for request in &requests {
        assert_eq!(request.query_param("tags"), None, "{}", request.url);
    }
    for asset in [&raw, &text, &linked] {
        let stored = mock
            .assets()
            .retrieve(RetrieveAsset::new(asset.id.clone()))
            .await
            .unwrap();
        assert_eq!(stored.tags, tags, "{}", asset.id);
        assert!(!stored.extra.contains_key("processingOptions"));
    }
}

#[tokio::test]
async fn failed_processing_can_be_retried_and_deleted_content_cannot() {
    let mock = MockServerClient::in_memory(options().moderate(|input: &MockModerationInput| {
        match input.trigger {
            MockModerationTrigger::Upload => MockOutcome::Failed.into(),
            _ => input.default_decision(),
        }
    }))
    .unwrap();
    let asset = mock.assets().create(kept("g.png", b"png")).await.unwrap();
    assert_eq!(
        asset.classification.status,
        AssetClassificationStatus::Failed
    );
    assert_eq!(
        asset.classification.failure_reason,
        Some(AssetFailureReason::ProcessingError)
    );
    let retried = mock.assets().retry(AssetId::new(&asset.id)).await.unwrap();
    assert_eq!(
        retried.classification.status,
        AssetClassificationStatus::Processing
    );
    assert_eq!(retried.classification.failure_reason, None);
    let error = mock
        .assets()
        .retry(AssetId::new(&asset.id))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetNotRetryable);
    assert_eq!(error.status().map(|status| status.as_u16()), Some(409));

    let removed = mock
        .assets()
        .remove_content(AssetId::new(&asset.id))
        .await
        .unwrap();
    assert_eq!(
        removed.content.removal_reason,
        Some(AssetContentRemovalReason::Requested)
    );
    // A deletion moves the asset into the trash, where it acts as deleted; `permanent` deletes it
    // for good.
    let trashed = mock
        .assets()
        .delete(DeleteAsset::new(&asset.id))
        .await
        .unwrap();
    let trashed = trashed.asset.unwrap();
    assert_eq!(trashed.id, asset.id);
    assert!(trashed.trashed_at.is_some());
    // A trashed asset acts as deleted unless it's asked for with `include_trashed`.
    let error = mock
        .assets()
        .retrieve(RetrieveAsset::new(&asset.id))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetNotFound);
    let retrieved = mock
        .assets()
        .retrieve(RetrieveAsset::new(&asset.id).include_trashed(true))
        .await
        .unwrap();
    assert_eq!(retrieved.trashed_at, trashed.trashed_at);
    let error = mock
        .assets()
        .delete(DeleteAsset::new(&asset.id))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetNotFound);
    let retrieved = mock
        .assets()
        .retrieve(RetrieveAsset::new(&asset.id).include_trashed(true))
        .await
        .unwrap();
    assert_eq!(retrieved.trashed_at, trashed.trashed_at);
    let deleted = mock
        .assets()
        .delete(DeleteAsset::new(&asset.id).permanent(true))
        .await
        .unwrap();
    assert_eq!(deleted.asset, None);
    let error = mock
        .assets()
        .retrieve(RetrieveAsset::new(&asset.id))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetNotFound);
    assert_eq!(error.status().map(|status| status.as_u16()), Some(404));
    assert!(error.request_id().unwrap().starts_with("mock-request-"));
}

#[tokio::test]
async fn list_filters_orders_and_pages_with_cursors() {
    let mock = MockServerClient::in_memory(options().moderate(|input: &MockModerationInput| {
        if input.queued {
            input.default_decision()
        } else {
            MockOutcome::Blocked.into()
        }
    }))
    .unwrap();
    let folder = mock
        .folders()
        .create(CreateFolder::new("Inbox"))
        .await
        .unwrap();
    let mut ids = Vec::new();
    for name in ["one", "two", "three"] {
        ids.push(mock.assets().create(named(name)).await.unwrap().id);
    }
    let blocked = mock.assets().classify(named("four")).await.unwrap();
    mock.assets()
        .move_asset(MoveAsset::new(ids[2].clone()).folder_id(folder.id.clone()))
        .await
        .unwrap();

    let first = mock
        .assets()
        .list(
            ListAssets::new()
                .page_size(2)
                .filter("classification.moderation.decision==null")
                .sort("createdAt"),
        )
        .await
        .unwrap();
    assert_eq!(
        first.items.iter().map(|a| a.id.clone()).collect::<Vec<_>>(),
        ids[..2]
    );
    assert!(first.has_more);
    let second = mock
        .assets()
        .list({
            let mut options = ListAssets::new()
                .page_size(2)
                .filter("classification.moderation.decision==null")
                .sort("createdAt");
            options.cursor = first.next_cursor;
            options
        })
        .await
        .unwrap();
    assert_eq!(
        second
            .items
            .iter()
            .map(|a| a.id.clone())
            .collect::<Vec<_>>(),
        ids[2..]
    );
    assert!(!second.has_more);

    let either = mock
        .assets()
        .list(ListAssets::new().filter(format!("name==fo*,id=in=({})", ids[0])))
        .await
        .unwrap();
    let mut found: Vec<_> = either.items.iter().map(|a| a.id.clone()).collect();
    found.sort();
    assert_eq!(found, vec![ids[0].clone(), blocked.id.clone()]);
    let in_folder = mock
        .assets()
        .list(ListAssets::new().filter(format!("folderId=={}", folder.id)))
        .await
        .unwrap();
    assert_eq!(in_folder.items.len(), 1);
    assert_eq!(in_folder.items[0].id, ids[2]);
    let error = mock
        .folders()
        .delete(FolderId::new(&folder.id))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::FolderNotEmpty);
}

/// A child asset moves with its parent, at any depth, and is never moved on its own, by
/// `move_asset` or a batch, which then changes nothing.
#[tokio::test]
async fn child_assets_move_with_their_parent_and_never_on_their_own() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let folder = mock
        .folders()
        .create(CreateFolder::new("Pages"))
        .await
        .unwrap();
    let mut ids = Vec::new();
    for name in ["page", "extracted", "nested"] {
        ids.push(mock.assets().create(named(name)).await.unwrap().id);
    }
    // The mock extracts no children itself, so these are linked as the pipeline would link them.
    mock.with_storage(|storage| {
        storage.assets.get_mut(&ids[1]).unwrap()["parentId"] = json!(ids[0]);
        storage.assets.get_mut(&ids[2]).unwrap()["parentId"] = json!(ids[1]);
    });
    let folders = || {
        mock.with_storage(|storage| {
            ids.iter()
                .map(|id| storage.assets[id]["folderId"].clone())
                .collect::<Vec<_>>()
        })
    };
    let moved = mock
        .assets()
        .move_asset(MoveAsset::new(ids[0].clone()).folder_id(folder.id.clone()))
        .await
        .unwrap();
    assert_eq!(moved.folder_id.as_deref(), Some(folder.id.as_str()));
    assert_eq!(folders(), vec![json!(folder.id); 3]);
    let error = mock
        .assets()
        .move_asset(MoveAsset::new(ids[1].clone()))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetChildNotMovable);
    let error = mock
        .assets()
        .batch(
            BatchAssets::new(
                vec![ids[0].clone(), ids[1].clone()],
                AssetBatchOperation::Move,
            )
            .clear_folder_id(),
        )
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetChildNotMovable);
    assert_eq!(folders(), vec![json!(folder.id); 3]);
    mock.assets()
        .batch(BatchAssets::new(vec![ids[0].clone()], AssetBatchOperation::Move).clear_folder_id())
        .await
        .unwrap();
    assert_eq!(folders(), vec![json!(null); 3]);
}

#[tokio::test]
async fn update_patches_and_search_matches_keywords() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock
        .assets()
        .create(named("holiday photo").external_id("old"))
        .await
        .unwrap();
    mock.assets().create(named("other")).await.unwrap();
    let updated = mock
        .assets()
        .update(
            UpdateAsset::new(asset.id.clone())
                .clear_external_id()
                .tags(vec!["beach".into()]),
        )
        .await
        .unwrap();
    assert_eq!(updated.external_id, None);
    assert_eq!(updated.name, "holiday photo");
    assert_eq!(updated.tags, vec!["beach".to_string()]);

    let results = mock
        .assets()
        .search(SearchAssets::new("Holiday beach"))
        .await
        .unwrap();
    assert_eq!(results.items.len(), 1);
    assert_eq!(results.items[0].asset.id, asset.id);
    assert_eq!(
        results.items[0].matched_fields,
        vec![
            SearchMatchField::Name,
            SearchMatchField::Tags,
            SearchMatchField::ContentExtractedText
        ]
    );
    assert_eq!(results.semantic_status, SemanticStatus::Disabled);
}

#[tokio::test]
async fn search_filters_by_decision() {
    let mock = MockServerClient::in_memory(options().moderate(|input| {
        if input.asset.name.starts_with("pending") {
            MockOutcome::Pending
        } else if input.asset.name.starts_with("blocked") {
            MockOutcome::Blocked
        } else {
            MockOutcome::Allowed
        }
    }))
    .unwrap();
    let allowed = mock
        .assets()
        .classify(kept("allowed-item.png", b"png"))
        .await
        .unwrap();
    let blocked = mock
        .assets()
        .classify(kept("blocked-item.png", b"png"))
        .await
        .unwrap();
    let pending = mock
        .assets()
        .create(kept("pending-item.png", b"png"))
        .await
        .unwrap();

    let allowed_hits = mock
        .assets()
        .search(SearchAssets::new("item").decision(AssetModerationStatus::Allowed))
        .await
        .unwrap();
    assert_eq!(
        allowed_hits
            .items
            .iter()
            .map(|item| item.asset.id.as_str())
            .collect::<Vec<_>>(),
        vec![allowed.id.as_str()]
    );
    let blocked_hits = mock
        .assets()
        .search(SearchAssets::new("item").decision(AssetModerationStatus::Blocked))
        .await
        .unwrap();
    assert_eq!(
        blocked_hits
            .items
            .iter()
            .map(|item| item.asset.id.as_str())
            .collect::<Vec<_>>(),
        vec![blocked.id.as_str()]
    );
    let pending_hits = mock
        .assets()
        .search(SearchAssets::new("item").decision(AssetModerationStatus::Pending))
        .await
        .unwrap();
    assert_eq!(
        pending_hits
            .items
            .iter()
            .map(|item| item.asset.id.as_str())
            .collect::<Vec<_>>(),
        vec![pending.id.as_str()]
    );
}

#[tokio::test]
async fn find_similar_checks_the_query_and_finds_nothing_without_an_index() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock
        .assets()
        .create(kept("photo.png", b"png"))
        .await
        .unwrap();
    assert!(asset.auto_tags.is_empty());
    assert_eq!(asset.alt_text, None);

    let found = mock
        .assets()
        .find_similar(FindSimilar::new(asset.id.clone()))
        .await
        .unwrap();
    assert_eq!(found.mode, SimilarAssetsMode::Similar);
    assert_eq!(found.status, SimilarAssetsStatus::Unavailable);
    assert!(found.items.is_empty());
    let duplicates = mock
        .assets()
        .find_similar(
            FindSimilar::new(asset.id.clone())
                .mode(SimilarAssetsMode::Duplicates)
                .page_size(20),
        )
        .await
        .unwrap();
    assert_eq!(duplicates.mode, SimilarAssetsMode::Duplicates);

    let missing = mock
        .assets()
        .find_similar(FindSimilar::new("asset_00000000000000000099"))
        .await
        .unwrap_err();
    assert_eq!(missing.code(), &ErrorCode::AssetNotFound);
    for (options, path, code) in [
        (
            FindSimilar::new(asset.id.clone()).mode("closest"),
            "mode",
            ErrorCode::ValidationInvalidValue,
        ),
        (
            FindSimilar::new(asset.id.clone()).page_size(0),
            "pageSize",
            ErrorCode::ValidationTooSmall,
        ),
        (
            FindSimilar::new(asset.id.clone()).page_size(21),
            "pageSize",
            ErrorCode::ValidationTooBig,
        ),
    ] {
        let error = mock.assets().find_similar(options).await.unwrap_err();
        assert_eq!(error.code(), &ErrorCode::ValidationInvalidRequest);
        assert_eq!(
            (
                &error.details()["issues"][0]["path"],
                &error.details()["issues"][0]["code"]
            ),
            (&json!(path), &json!(code.as_str()))
        );
    }
}

#[tokio::test]
async fn auto_tags_and_alt_text_can_be_edited_and_cleared() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock.assets().create(named("photo")).await.unwrap();
    let updated = mock
        .assets()
        .update(
            UpdateAsset::new(asset.id.clone())
                .auto_tags(vec!["beach".to_string()])
                .alt_text("A beach"),
        )
        .await
        .unwrap();
    assert_eq!(updated.auto_tags, vec!["beach".to_string()]);
    assert_eq!(updated.alt_text.as_deref(), Some("A beach"));
    let cleared = mock
        .assets()
        .update(
            UpdateAsset::new(asset.id.clone())
                .clear_auto_tags()
                .clear_alt_text(),
        )
        .await
        .unwrap();
    assert!(cleared.auto_tags.is_empty());
    assert_eq!(cleared.alt_text, None);
}

#[tokio::test]
async fn queued_responses_come_before_the_in_memory_state() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let first = mock.assets().create(named("x")).await.unwrap();
    mock.enqueue_api_error(ErrorCode::UsageUploadsPaused, "limit");
    let error = mock
        .assets()
        .retrieve(RetrieveAsset::new(&first.id))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::UsageUploadsPaused);
    assert_eq!(mock.remaining_responses(), 0);
    assert_eq!(
        mock.assets()
            .retrieve(RetrieveAsset::new(&first.id))
            .await
            .unwrap()
            .id,
        first.id
    );
}

#[tokio::test]
async fn enqueued_events_fill_in_their_fields_and_join_the_feed() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock.assets().create(named("x")).await.unwrap();
    let start = mock.events().list(ListEvents::default()).await.unwrap();
    let mut event = Event::new("", EventType::AssetUploaded);
    event.resource = Some(EventResource::asset(&asset.id));
    let event = mock.enqueue_event(event);
    assert_eq!(event.project_id, "project-1");
    // An event built without an actor is the mock API key's.
    assert_eq!(
        event.actor,
        Actor::new(ActorType::ApiKey, Some(MOCK_API_KEY_ID.into()))
    );
    // After the asset's asset.uploaded: its text is still processing.
    assert_eq!(
        event.resource,
        Some(EventResource::new(EventResourceKind::Asset, &asset.id, 2))
    );
    let page = mock
        .events()
        .list(ListEvents::new().cursor(start.next_cursor))
        .await
        .unwrap();
    assert_eq!(page.items, vec![event]);
    let error = mock
        .events()
        .list(ListEvents::new().cursor("bogus"))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::CursorInvalid);
}

/// The shared scenarios cover filtering by type and asset and cursors bound to their filters;
/// these are the types the API refuses and an empty `types` list, which filters nothing.
#[tokio::test]
async fn the_events_feed_refuses_unknown_types_and_an_empty_types_list_filters_nothing() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    // Like the API, the issue names the unknown item.
    for (types, path) in [
        (vec![EventType::from("asset.exploded")], "types.0"),
        (
            vec![EventType::AssetBlocked, EventType::from("blocked")],
            "types.1",
        ),
    ] {
        let error = mock
            .events()
            .list(ListEvents::new().types(types.clone()))
            .await
            .unwrap_err();
        assert_eq!(
            error.code(),
            &ErrorCode::ValidationInvalidRequest,
            "{types:?}"
        );
        assert_eq!(
            (
                &error.details()["issues"][0]["path"],
                &error.details()["issues"][0]["code"]
            ),
            (
                &json!(path),
                &json!(ErrorCode::ValidationInvalidValue.as_str())
            ),
            "{types:?}"
        );
    }
    let start = mock
        .events()
        .list(ListEvents::new().types(Vec::new()))
        .await
        .unwrap();
    let sent = mock.requests().last().unwrap().query.clone();
    assert!(sent.iter().all(|(key, _)| key != "types"), "{sent:?}");
    let asset = mock.assets().create(named("x")).await.unwrap();
    // The empty list's cursor continues the unfiltered feed.
    let page = mock
        .events()
        .list(ListEvents::new().cursor(start.next_cursor))
        .await
        .unwrap();
    assert_eq!(
        page.items
            .iter()
            .map(|event| (
                &event.event_type,
                event.resource.as_ref().map(|r| r.id.as_str())
            ))
            .collect::<Vec<_>>(),
        [(&EventType::AssetUploaded, Some(asset.id.as_str()))]
    );
}

#[tokio::test]
async fn mock_options_set_the_base_urls() {
    let mock = MockServerClient::in_memory(
        MockOptions::new()
            .api_base_url("http://localhost:8787/api/v1")
            .cdn_base_url("http://localhost:8788/cdn/v1"),
    )
    .unwrap();
    let asset = mock
        .assets()
        .create(SubmitAsset::text("hello"))
        .await
        .unwrap();
    let response = mock
        .cdn()
        .serve(CdnRequest::new().asset_id(asset.id.clone()))
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), 403);
    // Recorded paths are relative to the base URL each request went to.
    let paths: Vec<_> = mock.requests().into_iter().map(|r| r.path).collect();
    assert_eq!(paths[0], "/projects/project-1/assets");
    assert!(
        paths[1].starts_with(&format!("/assets/project-1/{}/", asset.id)),
        "{paths:?}"
    );
    let urls: Vec<_> = mock
        .requests()
        .into_iter()
        .map(|request| request.url)
        .collect();
    assert!(
        urls[0].starts_with("http://localhost:8787/api/v1/projects/project-1/assets?"),
        "{urls:?}"
    );
    assert!(
        urls[1].starts_with(&format!(
            "http://localhost:8788/cdn/v1/assets/project-1/{}/",
            asset.id
        )),
        "{urls:?}"
    );
}

/// The shared scenario covers the list lifecycle; these are entries taken from an asset's
/// perceptual hash, repeated hashes, entry paging and the entries a deleted list takes with it.
#[tokio::test]
async fn hash_list_entries_come_from_assets_and_go_with_their_list() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let hashed = mock.assets().create(kept("a.png", b"png")).await.unwrap();
    let unhashed = mock.assets().create(kept("b.png", b"png")).await.unwrap();
    let perceptual = "ab".repeat(32);
    mock.with_storage(|storage| {
        let content = &mut storage.assets.get_mut(&hashed.id).unwrap()["content"];
        content["perceptualHash"] = json!(perceptual);
        content["perceptualHashQuality"] = json!(87);
    });
    let lists = mock.hash_lists();
    let list = lists
        .create(CreateHashList::new("Removed", HashListAction::Block))
        .await
        .unwrap();

    let from_asset = AddHashListEntry::new(list.id.clone())
        .asset_id(hashed.id.clone())
        .label("Report 1");
    let entry = lists.add_entry(from_asset.clone()).await.unwrap();
    assert_eq!(
        (
            entry.hash.as_str(),
            entry.quality,
            entry.asset_id.as_deref()
        ),
        (perceptual.as_str(), Some(87), Some(hashed.id.as_str()))
    );
    assert_eq!(mock.requests().last().unwrap().response_status, Some(201));
    let again = lists.add_entry(from_asset).await.unwrap();
    assert_eq!(again.id, entry.id);
    assert_eq!(mock.requests().last().unwrap().response_status, Some(200));

    let not_hashed = lists
        .add_entry(AddHashListEntry::new(list.id.clone()).asset_id(unhashed.id.clone()))
        .await
        .unwrap_err();
    assert_eq!(not_hashed.code(), &ErrorCode::HashListAssetNotHashed);

    let newest = lists
        .add_entry(AddHashListEntry::new(list.id.clone()).hash("0".repeat(64)))
        .await
        .unwrap();
    let first = lists
        .list_entries(ListHashListEntries::new(list.id.clone()).page_size(1))
        .await
        .unwrap();
    assert_eq!(first.items[0].id, newest.id);
    assert!(first.has_more);
    let second = lists
        .list_entries({
            let mut options = ListHashListEntries::new(list.id.clone()).page_size(1);
            options.cursor = first.next_cursor;
            options
        })
        .await
        .unwrap();
    assert_eq!(second.items[0].id, entry.id);
    assert!(!second.has_more);

    lists.delete(HashListId::new(&list.id)).await.unwrap();
    let removed = lists
        .remove_entry(HashListEntryId::new(&list.id, &entry.id))
        .await
        .unwrap_err();
    assert_eq!(removed.code(), &ErrorCode::HashListNotFound);
    assert!(mock.with_storage(|storage| storage.hash_list_entries.is_empty()));
}

/// `harassment.insult` is a test input signal; the qualifier it declares is harassment-abuse.
/// A flag naming one its category doesn't have is refused with the test input's details.
#[test]
fn a_flag_refuses_an_unknown_qualifier_with_the_test_input_details() {
    let error = MockDecision::new(MockOutcome::Blocked)
        .flag("harassment", 0.93, &[("harassment-insult", 0.91)])
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidArgument);
    let details = error.details();
    assert_eq!(
        (
            &details["category"],
            &details["qualifier"],
            &details["reason"]
        ),
        (
            &json!("harassment"),
            &json!("harassment-insult"),
            &json!("unknown-qualifier")
        )
    );
    assert!(details["allowed"]
        .as_array()
        .is_some_and(|allowed| allowed.contains(&json!("harassment-abuse"))));
}

/// An error the `moderate` callback returns fails the request that triggered it, as the
/// client would report it, and leaves no asset behind.
#[tokio::test]
async fn a_moderate_error_fails_the_triggering_request() {
    let mock = MockServerClient::in_memory(options().moderate(|_: &MockModerationInput| {
        MockDecision::new(MockOutcome::Blocked).flag("gore", 0.9, &[])
    }))
    .unwrap();
    let error = mock.assets().classify(named("x")).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidArgument);
    assert_eq!(mock.requests()[0].response_status, None);
    assert!(mock.with_storage(|storage| storage.assets.is_empty() && storage.content.is_empty()));
}

/// A stored asset that is not a valid asset fails moderation with `sdk/invalid-response`
/// instead of reaching the callback as a default asset.
#[tokio::test]
async fn an_undecodable_stored_asset_never_reaches_moderate() {
    let calls = Arc::new(AtomicU64::new(0));
    let counted = calls.clone();
    let mock =
        MockServerClient::in_memory(options().moderate(move |input: &MockModerationInput| {
            counted.fetch_add(1, Ordering::SeqCst);
            input.default_decision()
        }))
        .unwrap();
    let asset = mock.assets().create(named("x")).await.unwrap();
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    mock.with_storage(|storage| {
        storage.assets.get_mut(&asset.id).unwrap()["createdAt"] = json!("yesterday");
    });
    let error = mock.complete_processing(&asset.id, None).unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidResponse);
    assert_eq!(calls.load(Ordering::SeqCst), 1);
}

/// The shared scenario covers finding and making a folder by its path; this is what refuses one,
/// and each upload that takes one.
#[tokio::test]
async fn an_upload_names_its_folder_by_path() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let made = |path: &str| UploadFolder::new(path).create_if_missing(true);
    for path in [
        "",
        "/a",
        "a/",
        "a/../b",
        &["a"; 11].join("/"),
        &"a".repeat(101),
    ] {
        let error = mock
            .assets()
            .create(named("x").folder(made(path)))
            .await
            .unwrap_err();
        assert_eq!(error.code(), &ErrorCode::ValidationInvalidRequest, "{path}");
    }
    assert!(mock.with_storage(|storage| storage.folders.is_empty()));

    let text = mock
        .text()
        .classify(ClassifyText::new("hello").folder(made(" posts / 1 ")))
        .await
        .unwrap();
    let mut first = Content::bytes(b"png".as_slice(), "image/png");
    first.is_final = Some(true);
    let image = SubmitAsset::multipart("a.png", first);
    let part = mock
        .assets()
        .create(image.folder(UploadFolder::new("posts/1")))
        .await
        .unwrap();
    assert!(text.folder_id.is_some());
    assert_eq!(part.folder_id, text.folder_id);
    let bundle = CreateBundle::new("Post", [BundleSubAsset::text("a", "hello")]);
    let bundle = mock
        .assets()
        .create_bundle(bundle.folder(UploadFolder::new("posts/1")))
        .await
        .unwrap();
    assert_eq!(bundle.folder_id, text.folder_id);

    let field = |error: calmlens::Error| error.details()["field"].clone();
    let open = mock
        .assets()
        .create(SubmitAsset::bundle("Open"))
        .await
        .unwrap();
    let error = mock
        .assets()
        .create(named("x").parent_id(&open.id).folder(made("new")))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::BundleSubAssetFieldNotAllowed);
    assert_eq!(field(error), "folder");
    let uploader = CreateUploader::new("posts", "Posts").folder_id(text.folder_id.unwrap());
    let uploader = mock.uploaders().create(uploader).await.unwrap();
    let error = mock
        .assets()
        .create(named("x").uploader_id(&uploader.id).folder(made("new")))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::UploaderFieldNotAllowed);
    assert_eq!(field(error), "folder");
    assert_eq!(mock.with_storage(|storage| storage.folders.len()), 2);
}

/// The shared scenarios cover returning the asset an external ID has and moving by path; this is
/// what refuses them, and what a move sends.
#[tokio::test]
async fn return_existing_and_moves_by_path_are_refused_as_the_api_refuses_them() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let field = |error: calmlens::Error| (error.code().clone(), error.details()["field"].clone());
    let existing = |options: SubmitAsset| options.external_id("photo-1").return_existing(true);
    let refused = (ErrorCode::ValidationInvalidRequest, json!("returnExisting"));
    let asset = mock.assets().create(existing(named("a"))).await.unwrap();

    let mut first = Content::bytes(b"png".as_slice(), "image/png");
    first.is_final = Some(true);
    for options in [
        SubmitAsset::multipart("a.png", first),
        SubmitAsset::bundle("Post"),
    ] {
        let error = mock.assets().create(existing(options)).await.unwrap_err();
        assert_eq!(field(error), refused);
    }
    let open = mock
        .assets()
        .create(SubmitAsset::bundle("Open"))
        .await
        .unwrap();
    let error = mock
        .assets()
        .create(named("x").parent_id(&open.id).return_existing(true))
        .await
        .unwrap_err();
    assert_eq!(
        field(error),
        (
            ErrorCode::BundleSubAssetFieldNotAllowed,
            json!("returnExisting")
        )
    );
    let url = existing(SubmitAsset::from_url("b", "https://example.com/b.png"));
    assert_eq!(mock.assets().create(url).await.unwrap().id, asset.id);
    let text = ClassifyText::new("hello")
        .external_id("photo-1")
        .return_existing(true);
    assert_eq!(mock.text().classify(text).await.unwrap().id, asset.id);
    assert_eq!(mock.with_storage(|storage| storage.assets.len()), 2);
    let sent = json!({
        "name": "x", "content": { "plainText": "hello" }, "externalId": "photo-1",
        "returnExisting": "yes",
    });
    let path = format!("/projects/{}/assets", asset.project_id);
    let error = mock
        .request(http::Method::POST, &path, Some(&sent))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ValidationInvalidRequest);
    let issue = &error.details()["issues"][0];
    assert_eq!(
        (&issue["path"], &issue["code"]),
        (
            &json!("returnExisting"),
            &json!(ErrorCode::ValidationInvalidType.as_str())
        )
    );

    let made = UploadFolder::new("posts/1").create_if_missing(true);
    let moved = mock
        .assets()
        .move_asset(MoveAsset::new(&asset.id).folder(made))
        .await
        .unwrap();
    assert!(moved.folder_id.is_some());
    let path = format!("/assets/{}/move", asset.id);
    for sent in [
        json!({}),
        json!({ "folderId": moved.folder_id, "folder": { "path": "posts/1" } }),
    ] {
        let error = mock
            .request(http::Method::POST, &path, Some(&sent))
            .await
            .unwrap_err();
        assert_eq!(
            field(error),
            (ErrorCode::ValidationInvalidRequest, json!("folderId"))
        );
    }
    let root = mock
        .assets()
        .move_asset(MoveAsset::new(&asset.id))
        .await
        .unwrap();
    assert_eq!(root.folder_id, None);
}

/// The shared scenario covers ensuring by key; this is what a replace does to fields left out,
/// and what a refused revision reports.
#[tokio::test]
async fn ensuring_an_uploader_replaces_it_and_reports_the_revision_it_conflicts_with() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let ensure = |definition: UploaderDefinition| EnsureUploaders::new(vec![definition]);
    let created = mock
        .uploaders()
        .ensure(ensure(
            UploaderDefinition::new("avatars", "Avatars")
                .enabled(false)
                .visibility(Visibility::Public)
                .folder_id("fldr_1")
                .allowed_content_types(vec!["image/*".into(), "image/*".into()]),
        ))
        .await
        .unwrap()
        .uploaders
        .remove(0);
    assert_eq!(created.allowed_content_types, Some(vec!["image/*".into()]));

    let replaced = mock
        .uploaders()
        .ensure(ensure(UploaderDefinition::new("avatars", "Avatars")))
        .await
        .unwrap()
        .uploaders
        .remove(0);
    assert_eq!(replaced.id, created.id);
    assert_eq!(replaced.revision, 2);
    assert!(replaced.enabled);
    assert_eq!(replaced.visibility, Visibility::Private);
    assert_eq!(replaced.folder_id, None);
    assert_eq!(replaced.allowed_content_types, None);

    let error = mock
        .uploaders()
        .ensure(ensure(
            UploaderDefinition::new("avatars", "Avatars").revision(1),
        ))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::UploaderRevisionConflict);
    assert_eq!(error.details()["key"], "avatars");
    assert_eq!(error.details()["revision"], 2);
}

#[tokio::test]
async fn an_uploaders_settings_by_type_are_normalised_and_limit_uploads_of_that_type() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let by_type = || {
        [
            ("image", UploaderTypeSettings::new().max_size_in_bytes(4)),
            ("video", UploaderTypeSettings::new()),
            (
                "plaintext-document",
                UploaderTypeSettings::new().max_size_in_bytes(3),
            ),
            (
                "multimedia-document",
                UploaderTypeSettings::new().max_size_in_bytes(2),
            ),
        ]
    };
    let created = mock
        .uploaders()
        .create(CreateUploader::new("media", "Media").by_type(by_type()))
        .await
        .unwrap();
    let stored = created.by_type.unwrap();
    assert_eq!(stored.len(), 3);
    assert_eq!(stored["image"].max_size_in_bytes, Some(4));

    let same = mock
        .uploaders()
        .update(UpdateUploader::new(&created.id).by_type(by_type()))
        .await
        .unwrap();
    assert_eq!(same.revision, 1);

    let file = |content_type: &str| {
        SubmitAsset::new("file", Content::bytes(&b"hello"[..], content_type))
            .uploader_id(&created.id)
    };
    for (content_type, limit) in [
        ("Image/PNG; q=1", 4),
        ("application/json; charset=utf-8", 3),
        ("application/msword", 2),
    ] {
        let error = mock
            .assets()
            .create(file(content_type))
            .await
            .expect_err(content_type);
        assert_eq!(error.code(), &ErrorCode::UploadTooLarge);
        assert_eq!(error.details()["limitBytes"], limit, "{content_type}");
    }
    mock.assets().create(file("video/mp4")).await.unwrap();

    let cleared = mock
        .uploaders()
        .update(UpdateUploader::new(&created.id).clear_by_type())
        .await
        .unwrap();
    assert_eq!(cleared.by_type, None);
    assert_eq!(cleared.revision, 2);
}

#[tokio::test]
async fn an_uploaders_file_types_decide_what_it_takes_and_the_closest_one_its_limit() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let limit = |bytes| UploaderTypeSettings::new().max_size_in_bytes(bytes);
    let uploader = mock
        .uploaders()
        .create(
            CreateUploader::new("scans", "Scans")
                .allowed_content_types(["image", ".PDF", ".pdf"])
                .max_size_in_bytes(3)
                .by_type([("multimedia-document", limit(20)), (".pdf", limit(5))]),
        )
        .await
        .unwrap();
    assert_eq!(
        uploader.allowed_content_types,
        Some(vec!["image".into(), ".pdf".into()])
    );
    let upload = |content_type: &str, content: &'static str| {
        let content = Content::bytes(content.as_bytes(), content_type);
        let asset = SubmitAsset::new("scan.pdf", content).uploader_id(&uploader.id);
        let mock = mock.clone();
        async move { mock.assets().create(asset).await }
    };
    upload("application/pdf", "12345").await.unwrap();
    let docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    let error = upload(docx, "1").await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::UploadUnsupportedType);
    for (content_type, limit) in [("application/pdf", 5), ("image/png", 3)] {
        let error = upload(content_type, "123456").await.unwrap_err();
        assert_eq!(error.code(), &ErrorCode::UploadTooLarge, "{content_type}");
        assert_eq!(error.details()["limitBytes"], limit, "{content_type}");
    }
}

#[tokio::test]
async fn accept_filters_lists_and_searches_by_file_type() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    for (name, content_type) in [
        ("scan letter", "application/msword"),
        ("scan note", "text/plain"),
        ("scan photo", "image/png"),
        ("scan report", "application/pdf"),
    ] {
        let content = Content::bytes(&b"x"[..], content_type);
        mock.assets()
            .create(SubmitAsset::new(name, content))
            .await
            .unwrap();
    }
    for (accept, want) in [
        ("image, .PDF", vec!["scan photo", "scan report"]),
        ("multimedia-document", vec!["scan letter", "scan report"]),
        ("text/*", vec!["scan note"]),
    ] {
        let listed = mock
            .assets()
            .list(ListAssets::new().accept(accept))
            .await
            .unwrap();
        let mut names: Vec<_> = listed.items.into_iter().map(|asset| asset.name).collect();
        names.sort();
        assert_eq!(names, want, "listing {accept}");
        let found = mock
            .assets()
            .search(SearchAssets::new("scan").accept(accept))
            .await
            .unwrap();
        let mut names: Vec<_> = found.items.into_iter().map(|hit| hit.asset.name).collect();
        names.sort();
        assert_eq!(names, want, "searching {accept}");
    }
}

#[tokio::test]
async fn iterating_uploaders_pages_oldest_first_and_fails_with_the_listing() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let keys = ["first", "second", "third"];
    for key in keys {
        mock.uploaders()
            .ensure(EnsureUploaders::new(vec![UploaderDefinition::new(
                key, key,
            )]))
            .await
            .unwrap();
    }
    let by_one = || ListUploaders::new().page_size(1);
    let uploaders: Vec<Uploader> = mock
        .uploaders()
        .iterate(by_one())
        .try_collect()
        .await
        .unwrap();
    assert_eq!(
        uploaders.iter().map(|u| u.key.as_str()).collect::<Vec<_>>(),
        keys
    );
    assert_eq!(
        mock.requests().iter().filter(|r| r.method == "GET").count(),
        3
    );

    mock.fail_next_request(
        MockFailure::Api(ErrorCode::ServerInternalError),
        MockFailureOptions::new().operation("uploaders.iterate"),
    )
    .unwrap();
    let error = mock
        .uploaders()
        .iterate(by_one())
        .try_collect::<Vec<_>>()
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ServerInternalError);
}

/// Settings left out return to their defaults, so a change to one setting starts from those read.
#[tokio::test]
async fn updating_settings_replaces_them_and_only_a_real_change_moves_the_revision() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let projects = mock.projects();
    let changed = projects
        .replace_settings(ReplaceProjectSettings::new(
            ProjectSettingsDefinition::new()
                .store_sensitive_metadata(true)
                .remote_url_rule(RemoteUrlRule::new(
                    RemoteUrlRuleMode::Allow,
                    vec!["example.com".into()],
                ))
                .human_review(HumanReviewDefinition::new().allowed_sample_percent(2.5)),
        ))
        .await
        .unwrap();
    assert_eq!(changed.revision, 2);

    let read = projects.retrieve_settings().await.unwrap();
    let mut definition = ProjectSettingsDefinition::from(read.settings.clone());
    definition.streaming_enabled = Some(true);
    let kept = projects
        .replace_settings(ReplaceProjectSettings::new(definition.clone()).revision(read.revision))
        .await
        .unwrap();
    assert_eq!(kept.revision, 3);
    assert!(kept.settings.streaming_enabled);
    assert!(kept.settings.store_sensitive_metadata);
    assert_eq!(kept.settings.remote_url_rule, read.settings.remote_url_rule);
    assert_eq!(kept.settings.human_review.allowed_sample_percent, 2.5);

    let unchanged = projects
        .replace_settings(ReplaceProjectSettings::new(definition))
        .await
        .unwrap();
    assert_eq!(unchanged.revision, 3);

    let reset = projects
        .replace_settings(ReplaceProjectSettings::new(
            ProjectSettingsDefinition::default(),
        ))
        .await
        .unwrap();
    assert_eq!(reset.revision, 4);
    assert!(reset.settings.block_unmoderated_assets);
    assert!(!reset.settings.store_sensitive_metadata);
    assert_eq!(reset.settings.remote_url_rule, None);
    assert_eq!(reset.settings.human_review.allowed_sample_percent, 0.0);
}

#[tokio::test]
async fn ensuring_metadata_fields_replaces_by_id_and_keeps_the_others_in_order() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let field = |id: &str, title: &str| {
        MetadataFieldDefinition::new(id, title, MetadataFieldType::String)
            .icon(MetadataFieldIcon::Tag)
            .color("#2563eb")
    };
    let ensure = |fields: Vec<MetadataFieldDefinition>| EnsureMetadataFields::new(fields);
    let fields = mock.metadata_fields();
    fields
        .ensure(ensure(vec![
            field("userId", "User"),
            field("orderId", "Order"),
        ]))
        .await
        .unwrap();
    let changed = fields
        .ensure(ensure(vec![
            field("sku", "SKU"),
            field("userId", "Account"),
        ]))
        .await
        .unwrap();
    assert_eq!(changed.revision, 3);
    assert_eq!(
        changed
            .fields
            .iter()
            .map(|f| (f.id.as_str(), f.title.as_str()))
            .collect::<Vec<_>>(),
        [("userId", "Account"), ("orderId", "Order"), ("sku", "SKU")]
    );
    let unchanged = fields
        .ensure(ensure(vec![field("sku", "SKU")]))
        .await
        .unwrap();
    assert_eq!(unchanged.revision, 3);
    assert_eq!(unchanged.fields, changed.fields);

    let error = fields
        .delete(DeleteMetadataField::new("sku").revision(1))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ProjectSettingsRevisionConflict);
    assert_eq!(fields.list().await.unwrap().fields.len(), 3);
}

#[tokio::test]
async fn project_usage_counts_and_validates_period() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    mock.text()
        .classify(ClassifyText::new("hello"))
        .await
        .unwrap();

    let month = mock
        .projects()
        .retrieve_usage(RetrieveProjectUsage::new())
        .await
        .unwrap();
    assert_eq!(month.period.kind, ProjectUsagePeriodKind::Month);
    assert!(month.period.start < month.period.end);
    let text_meter = month
        .meters
        .iter()
        .find(|m| m.meter == UsageMeter::TextClassificationTokens)
        .unwrap();
    assert_eq!(text_meter.quantity, 1.0);
    assert_eq!(text_meter.daily.len(), 1);
    assert_eq!(text_meter.daily[0].quantity, 1.0);

    let year = mock
        .projects()
        .retrieve_usage(RetrieveProjectUsage::new().period(ProjectUsagePeriodKind::Year))
        .await
        .unwrap();
    assert_eq!(year.period.kind, ProjectUsagePeriodKind::Year);
    assert!(year.period.start <= year.period.end);

    let invalid = mock
        .projects()
        .retrieve_usage(RetrieveProjectUsage::new().period(ProjectUsagePeriodKind::from("week")))
        .await
        .unwrap_err();
    assert_eq!(invalid.code(), &ErrorCode::ValidationInvalidRequest);
}

/// Every asset the mock returns, from a request or a helper, carries the `resource.sequence` of
/// its latest event as `sequence`, though the stored asset never holds it.
#[tokio::test]
async fn assets_carry_the_sequence_of_their_latest_event() {
    let seen = Arc::new(AtomicU64::new(u64::MAX));
    let mock = MockServerClient::in_memory(options().moderate({
        let seen = seen.clone();
        move |input: &MockModerationInput| {
            seen.store(input.asset.sequence, Ordering::SeqCst);
            match input.trigger {
                MockModerationTrigger::Upload => MockOutcome::Pending.into(),
                _ => input.default_decision(),
            }
        }
    }))
    .unwrap();
    // asset.uploaded only: processing hasn't settled.
    let uploaded = mock
        .assets()
        .create(kept("photo.png", b"png"))
        .await
        .unwrap();
    assert_eq!(uploaded.sequence, 1);
    // asset.classified and asset.allowed follow; moderation saw the asset before them.
    let processed = mock.complete_processing(&uploaded.id, None).unwrap();
    assert_eq!(seen.load(Ordering::SeqCst), 1);
    assert_eq!(processed.sequence, 3);
    let decided = mock
        .decide(&uploaded.id, AssetModerationDecision::Blocked)
        .unwrap();
    assert_eq!(decided.sequence, 4);
    let retrieved = mock
        .assets()
        .retrieve(RetrieveAsset::new(&uploaded.id))
        .await
        .unwrap();
    assert_eq!(retrieved.sequence, 4);
    let listed = mock.assets().list(ListAssets::default()).await.unwrap();
    assert_eq!(
        listed
            .items
            .iter()
            .map(|asset| asset.sequence)
            .collect::<Vec<_>>(),
        vec![4]
    );
    let found = mock
        .assets()
        .search(SearchAssets::new("photo.png"))
        .await
        .unwrap();
    assert_eq!(found.items[0].asset.sequence, 4);
    // The sequence is the mock's own, not the stored asset's.
    assert_eq!(
        mock.with_storage(|storage| storage.assets[&uploaded.id]["sequence"].clone()),
        json!(0)
    );

    // An enqueued event changes no stored state but still takes the asset's next number.
    let mut queued = Event::new("", EventType::AssetReviewRequested);
    // Any given sequence is replaced by the asset's next.
    queued.resource = Some(EventResource::new(
        EventResourceKind::Asset,
        &uploaded.id,
        99,
    ));
    let queued = mock.enqueue_event(queued);
    assert_eq!(queued.resource.as_ref().map(|r| r.sequence), Some(5));
    mock.clear_requests();
    let current = mock
        .events()
        .retrieve_asset(&queued)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        (current.id.as_str(), current.sequence),
        (uploaded.id.as_str(), 5)
    );
    let requests = mock.requests();
    assert_eq!(requests.len(), 1);
    assert_eq!(requests[0].path, format!("/assets/{}", uploaded.id));
}

/// `events().retrieve_asset` returns `None` for an event that isn't about an asset, sending
/// nothing, and reads a webhook delivery's asset like a feed event's.
#[tokio::test]
async fn retrieve_asset_returns_none_for_an_event_without_an_asset() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let event = mock.enqueue_event(Event::new("", EventType::ApiKeyCreated));
    assert_eq!(event.resource, None);
    // An event about another kind of resource isn't about an asset either, and the mock keeps
    // its resource as given.
    let mut member = Event::new("", EventType::ProjectMemberJoined);
    let resource = EventResource::new(EventResourceKind::Member, "mem_1", 3);
    member.resource = Some(resource.clone());
    let member = mock.enqueue_event(member);
    assert_eq!(member.resource, Some(resource));
    mock.clear_requests();
    assert_eq!(mock.events().retrieve_asset(&event).await.unwrap(), None);
    assert_eq!(mock.events().retrieve_asset(&member).await.unwrap(), None);
    assert!(mock.requests().is_empty());

    let asset = mock.assets().create(named("note")).await.unwrap();
    let mut about = Event::new("", EventType::AssetReviewRequested);
    about.resource = Some(EventResource::asset(&asset.id));
    let delivery = WebhookEventPayload::from_event(&mock.enqueue_event(about));
    let current = mock
        .events()
        .retrieve_asset(&delivery)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(current.id, asset.id);
    assert_eq!(
        Some(current.sequence),
        delivery.resource.as_ref().map(|r| r.sequence)
    );

    mock.assets()
        .delete(DeleteAsset::new(&asset.id).permanent(true))
        .await
        .unwrap();
    let error = mock.events().retrieve_asset(&delivery).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetNotFound);
}

/// Like the API, `asset/duplicate-external-id` names the asset that already has the external ID,
/// on upload and on update.
#[tokio::test]
async fn duplicate_external_ids_name_the_asset_holding_them() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let holder = mock
        .assets()
        .create(named("first").external_id("post-1"))
        .await
        .unwrap();
    let error = mock
        .assets()
        .create(named("second").external_id("post-1"))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetDuplicateExternalId);
    assert_eq!(error.details()["assetId"], json!(holder.id));

    let other = mock.assets().create(named("third")).await.unwrap();
    let error = mock
        .assets()
        .update(UpdateAsset::new(&other.id).external_id("post-1"))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetDuplicateExternalId);
    assert_eq!(error.details()["assetId"], json!(holder.id));
}

#[tokio::test]
async fn failures_name_operations_as_on_attempt_reports_them() {
    let reported = Arc::new(Mutex::new(Vec::new()));
    let hook = reported.clone();
    let mock = MockServerClient::in_memory(options().on_attempt(move |event| {
        hook.lock().unwrap().push(event.operation);
    }))
    .unwrap();
    // A Rust method path is not an operation name.
    let error = mock
        .fail_next_request(
            MockFailure::TransportError,
            MockFailureOptions::new().operation("assets().retrieve"),
        )
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidArgument);
    mock.fail_next_request(
        MockFailure::TransportError,
        MockFailureOptions::new().operation("assets.retrieve"),
    )
    .unwrap();
    // Another operation's request passes; the retrieve takes the failure.
    mock.folders().list(ListFolders::default()).await.unwrap();
    let error = mock
        .assets()
        .retrieve(RetrieveAsset::new("asset-1"))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::TransportError);
    // The failed request is reported under the name the failure took.
    assert_eq!(
        reported.lock().unwrap().last().copied().flatten(),
        Some("assets.retrieve")
    );
}

/// A reply's references to earlier posts, each the asset ID of a text post kept with
/// `characters` characters, or one whose content is gone.
async fn text_post(mock: &MockServerClient, characters: usize, keep: bool) -> String {
    let post = SubmitAsset::new("post", Content::text("é".repeat(characters)))
        .processing_options(ProcessingOptions::new().retain_content(keep));
    mock.assets().classify(post).await.unwrap().id.to_string()
}
fn reply(references: &[&String]) -> SubmitAsset {
    named("reply")
        .processing_options(ProcessingOptions::new().retain_content(true))
        .context(ModerationContext::new(
            references
                .iter()
                .map(|id| ModerationContextItem::new(id.as_str())),
        ))
}
fn kept_references(asset: &Asset) -> Vec<String> {
    let items = asset.context.as_ref().map(|context| context.items.clone());
    items
        .unwrap_or_default()
        .into_iter()
        .map(|item| item.asset_id)
        .collect()
}

/// The SDK can't read the earlier posts, so it sends every reference for CalmLens to choose
/// from; the mock, like the API, keeps the most recent 10.
#[tokio::test]
async fn sends_every_context_reference() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let mut posts = Vec::new();
    for _ in 0..12 {
        posts.push(text_post(&mock, 1, true).await);
    }
    let asset = mock
        .assets()
        .classify(reply(&posts.iter().collect::<Vec<_>>()))
        .await
        .unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&mock.requests().last().unwrap().body).unwrap();
    let sent: Vec<_> = posts.iter().map(|id| json!({ "assetId": id })).collect();
    assert_eq!(body["context"]["items"], json!(sent));
    assert_eq!(kept_references(&asset), posts[2..]);
}

/// Like the API, the mock reads each referenced post's text from its asset, at most 2,000
/// characters of it, and keeps the most recent references that fit in 8,000 characters. A
/// reference to an asset the project doesn't have counts for nothing and is listed in
/// `missing_items`; one to a post whose content isn't retained is refused, naming it.
#[tokio::test]
async fn keeps_the_context_references_whose_text_fits() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let medium = text_post(&mock, 1_500, true).await;
    let mut long = Vec::new();
    for _ in 0..4 {
        // Read as 2,000 characters each.
        long.push(text_post(&mock, 3_000, true).await);
    }
    let kept = async |references: &[&String]| {
        let asset = mock.assets().classify(reply(references)).await.unwrap();
        kept_references(&asset)
    };
    assert_eq!(
        kept(&[&medium, &long[0], &long[1], &long[2], &long[3]]).await,
        long
    );
    assert_eq!(
        kept(&[&long[0], &medium, &long[1], &long[2]]).await,
        [
            long[0].clone(),
            medium.clone(),
            long[1].clone(),
            long[2].clone()
        ]
    );

    let unknown = "asset_unknown0000000000000".to_owned();
    let asset = mock
        .assets()
        .classify(reply(&[&medium, &unknown]))
        .await
        .unwrap();
    let context = asset.context.unwrap();
    let ids = |items: &[ModerationContextItem]| -> Vec<String> {
        items.iter().map(|item| item.asset_id.clone()).collect()
    };
    assert_eq!(
        (
            ids(&context.items),
            context.missing_items.as_deref().map(ids)
        ),
        (vec![medium.clone()], Some(vec![unknown]))
    );

    let unretained = text_post(&mock, 10, false).await;
    let error = mock
        .assets()
        .classify(reply(&[&medium, &unretained]))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ContextContentNotRetained);
    assert_eq!(error.details()["assetId"], unretained);
}

#[tokio::test]
async fn a_declared_perceptual_hash_makes_a_copy_a_near_match_of_a_listed_image() {
    // `hash` with its first `bits` bits (a multiple of 4) inverted.
    let flip = |hash: &str, bits: usize| -> String {
        hash.chars()
            .enumerate()
            .map(|(i, digit)| match i < bits / 4 {
                true => char::from_digit(15 - digit.to_digit(16).unwrap(), 16).unwrap(),
                false => digit,
            })
            .collect()
    };
    let matches = |asset: &Asset| -> Vec<(f64, HashListAction)> {
        let raw = asset.classification.moderation.raw.as_ref().unwrap();
        raw.hash_matches
            .iter()
            .map(|found| (found.distance, found.action.clone()))
            .collect()
    };
    let mock = MockServerClient::in_memory(options()).unwrap();
    let original = mock
        .assets()
        .classify(kept("a.png", b"original"))
        .await
        .unwrap();
    let listed = original.content.perceptual_hash.clone().unwrap();
    let list = mock
        .hash_lists()
        .create(CreateHashList::new("Removed images", HashListAction::Block))
        .await
        .unwrap();
    let entry = mock
        .hash_lists()
        .add_entry(AddHashListEntry::new(list.id.clone()).asset_id(original.id.clone()))
        .await
        .unwrap();

    mock.set_perceptual_hash(b"resized".to_vec(), &flip(&listed, 12), 100)
        .unwrap();
    let copy = mock
        .assets()
        .classify(kept("b.png", b"resized"))
        .await
        .unwrap();
    let moderation = &copy.classification.moderation;
    let found = &moderation.raw.as_ref().unwrap().hash_matches;
    assert_eq!(copy.content.perceptual_hash, Some(flip(&listed, 12)));
    assert_eq!(moderation.decision, Some(AssetModerationDecision::Blocked));
    assert_eq!(
        serde_json::to_value(&moderation.automated.as_ref().unwrap().source).unwrap(),
        json!("hash-list")
    );
    assert_eq!(
        (
            found.len(),
            found[0].hash_list_id.as_str(),
            found[0].hash_list_entry_id.as_str()
        ),
        (1, list.id.as_str(), entry.id.as_str())
    );
    assert_eq!(matches(&copy), vec![(12.0, HashListAction::Block)]);

    // A block list only flags a looser match, and ignores one more than 31 bits away.
    mock.set_perceptual_hash(b"resized".to_vec(), &flip(&listed, 20), 100)
        .unwrap();
    let copy = mock
        .assets()
        .classify(kept("b.png", b"resized"))
        .await
        .unwrap();
    assert_eq!(
        copy.classification.moderation.decision,
        Some(AssetModerationDecision::Allowed)
    );
    assert_eq!(matches(&copy), vec![(20.0, HashListAction::Flag)]);
    mock.set_perceptual_hash(b"resized".to_vec(), &flip(&listed, 32), 100)
        .unwrap();
    let copy = mock
        .assets()
        .classify(kept("b.png", b"resized"))
        .await
        .unwrap();
    assert_eq!(matches(&copy), vec![]);

    // A hash below quality 50 matches nothing.
    mock.set_perceptual_hash(b"resized".to_vec(), &listed, 40)
        .unwrap();
    let copy = mock
        .assets()
        .classify(kept("b.png", b"resized"))
        .await
        .unwrap();
    assert_eq!(
        (copy.content.perceptual_hash_quality, matches(&copy)),
        (Some(40), vec![])
    );
    for (hash, quality) in [("abc".to_owned(), 100), ("0".repeat(64), 101)] {
        let error = mock
            .set_perceptual_hash(b"resized".to_vec(), &hash, quality)
            .unwrap_err();
        assert_eq!(error.code(), &ErrorCode::InvalidArgument);
    }
}

/// Like the API, every write honours an `Idempotency-Key`: a repeat replays the first response,
/// the same key on a different request is refused, and a keyed DELETE runs once.
#[tokio::test]
async fn every_keyed_write_replays_its_first_response() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let keyed = |key: &str| mock.with_options(calmlens::RequestOptions::new().idempotency_key(key));
    let first = keyed("folder-1")
        .folders()
        .create(CreateFolder::new("Photos"))
        .await
        .unwrap();
    let again = keyed("folder-1")
        .folders()
        .create(CreateFolder::new("Photos"))
        .await
        .unwrap();
    let response = again.last_response().unwrap();
    assert_eq!(again.id, first.id);
    assert_eq!(response.status.as_u16(), 201);
    assert_eq!(response.headers.get("idempotent-replayed").unwrap(), "true");
    let page = mock.folders().list(ListFolders::default()).await.unwrap();
    assert_eq!(page.items.len(), 1);
    let error = keyed("folder-1")
        .folders()
        .create(CreateFolder::new("Videos"))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::IdempotencyKeyReused);

    let remove = keyed("remove-1");
    remove
        .folders()
        .delete(FolderId::new(&first.id))
        .await
        .unwrap();
    remove
        .folders()
        .delete(FolderId::new(&first.id))
        .await
        .unwrap();
    let error = mock
        .folders()
        .delete(FolderId::new(&first.id))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::FolderNotFound);
}

/// A keyed write that fails transiently, such as a folder rename (a PATCH), is retried with the
/// same key; without a key it is sent once.
#[tokio::test]
async fn retries_a_keyed_folder_rename() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let folder = mock
        .folders()
        .create(CreateFolder::new("Photos"))
        .await
        .unwrap();
    let fail = || {
        mock.fail_next_request(
            MockFailure::Api(ErrorCode::ServerInternalError),
            MockFailureOptions::new().operation("folders.update"),
        )
        .unwrap()
    };
    fail();
    let renamed = mock
        .with_options(
            calmlens::RequestOptions::new()
                .idempotency_key("rename-1")
                .max_retries(1),
        )
        .folders()
        .update(UpdateFolder::new(&folder.id).name("Pictures"))
        .await
        .unwrap();
    assert_eq!(renamed.name, "Pictures");
    assert_eq!(
        renamed.last_response().unwrap().idempotency_key.as_deref(),
        Some("rename-1")
    );
    fail();
    let error = mock
        .with_options(calmlens::RequestOptions::new().max_retries(1))
        .folders()
        .update(UpdateFolder::new(&folder.id).name("Images"))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ServerInternalError);
}

/// `lenses().ensure` sends more lenses than one request takes in several, each with a key of its
/// own.
#[tokio::test]
async fn ensure_lenses_keys_each_request() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let lenses: Vec<_> = (0..=calmlens::ENSURE_LENSES_MAX_PER_REQUEST)
        .map(|index| LensDefinition::new(format!("lens-{index}"), "Lens", "image"))
        .collect();
    mock.with_options(calmlens::RequestOptions::new().idempotency_key("lenses-1"))
        .lenses()
        .ensure(EnsureLenses::new(lenses))
        .await
        .unwrap();
    let keys: Vec<_> = mock
        .requests()
        .iter()
        .map(|request| request.headers.get("idempotency-key").cloned())
        .collect();
    assert_eq!(
        keys,
        [
            Some("lenses-1:chunk-1".to_owned()),
            Some("lenses-1:chunk-2".to_owned())
        ]
    );
}

/// Like the API, plain text content without a type is `text/plain`: the client sends it as
/// `text/plain`, and the mock stores a JSON body that leaves the type out as `text/plain`.
#[tokio::test]
async fn plain_text_without_a_type_is_text_plain() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let untyped = Content {
        mime_type: String::new(),
        ..Content::text("hi")
    };
    let asset = mock
        .assets()
        .classify(SubmitAsset::new("note", untyped))
        .await
        .unwrap();
    assert_eq!(asset.content.format.as_deref(), Some("text/plain"));
    assert_eq!(
        mock.last_request().unwrap().json().unwrap()["content"],
        json!({"plainText": "hi", "type": "text/plain"})
    );
    let raw = mock
        .request(
            http::Method::POST,
            "/projects/project-1/assets?wait=true",
            Some(&json!({"name": "raw", "content": {"plainText": "hello"}})),
        )
        .await
        .unwrap();
    assert_eq!(raw["content"]["format"], "text/plain");
}

/// The stored events of `event_type`, as JSON.
fn events_of(mock: &MockServerClient, event_type: &str) -> Vec<serde_json::Value> {
    mock.with_storage(|storage| {
        storage
            .events
            .iter()
            .filter(|event| event["type"] == event_type)
            .cloned()
            .collect()
    })
}
fn fact<'a>(event: &'a serde_json::Value, key: &str) -> &'a serde_json::Value {
    event["facts"]
        .as_array()
        .unwrap()
        .iter()
        .find(|fact| fact["key"] == key)
        .map_or(&serde_json::Value::Null, |fact| &fact["value"])
}
fn history_types(asset: &Asset) -> Vec<AssetHistoryEntryType> {
    let history = &asset.classification.moderation.history;
    history
        .iter()
        .map(|entry| entry.entry_type.clone())
        .collect()
}

/// Like the API: the automated decision opens the history, every report is recorded and sends
/// `asset.reported` (also one joining a waiting review), and an API decision records its
/// categories and settles the queued review, sending `asset.review-completed`.
#[tokio::test]
async fn the_history_records_reports_and_decisions() {
    use AssetHistoryEntryType::*;
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock.assets().classify(named("post")).await.unwrap();
    assert_eq!(history_types(&asset), [Moderated]);
    let report = RequestAssetReview::new(&asset.id)
        .note("rude")
        .reporter_id(" user-9 ");
    let review = mock.assets().request_review(report.clone()).await.unwrap();
    let again = mock
        .assets()
        .request_review(RequestAssetReview::new(&asset.id).note("again"))
        .await
        .unwrap();
    assert_eq!(
        (again.id.as_str(), again.note.as_deref()),
        (review.id.as_str(), Some("again"))
    );
    let reported = events_of(&mock, "asset.reported");
    assert_eq!(reported.len(), 2);
    assert_eq!(
        (
            fact(&reported[0], "reporter-id"),
            fact(&reported[0], "review-id")
        ),
        (&json!("user-9"), &json!(review.id))
    );
    assert_eq!(
        fact(&events_of(&mock, "asset.review-requested")[0], "note"),
        &json!(null)
    );
    // Like the API's schema, each category may be listed once.
    let repeated = mock
        .assets()
        .decide(
            DecideAsset::new(&asset.id, AssetModerationDecision::Blocked, "Abuse").categories([
                ClassificationCategory::Harassment,
                ClassificationCategory::Harassment,
            ]),
        )
        .await
        .unwrap_err();
    assert_eq!(
        (
            repeated.code(),
            &repeated.details()["issues"][0]["path"],
            &repeated.details()["issues"][0]["code"]
        ),
        (
            &ErrorCode::ValidationInvalidRequest,
            &json!("categories"),
            &json!(ErrorCode::ValidationInvalidValue.as_str())
        )
    );
    let decided = mock
        .assets()
        .decide(
            DecideAsset::new(&asset.id, AssetModerationDecision::Blocked, "Abuse")
                .categories([ClassificationCategory::Harassment]),
        )
        .await
        .unwrap();
    assert_eq!(
        history_types(&decided),
        [Moderated, Reported, ReviewRequested, Reported, Decided]
    );
    let entry = decided.classification.moderation.history.last().unwrap();
    assert_eq!(
        (
            &entry.previous_decision,
            entry.applied,
            &entry.categories,
            entry.review_id.as_deref(),
            &entry.actor.actor_type
        ),
        (
            &Some(AssetModerationDecision::Allowed),
            Some(true),
            &Some(vec![ClassificationCategory::Harassment]),
            Some(review.id.as_str()),
            &ActorType::ApiKey
        )
    );
    let completed = events_of(&mock, "asset.review-completed");
    assert_eq!(
        (
            fact(&completed[0], "applied-to-asset"),
            fact(&completed[0], "reviewer-categories")
        ),
        (&json!(true), &json!(["harassment"]))
    );
    assert_eq!(
        fact(&events_of(&mock, "asset.blocked")[0], "reviewer-categories"),
        &json!(["harassment"])
    );
    let error = mock
        .assets()
        .request_review(RequestAssetReview::new(&asset.id).reporter_id(" "))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ValidationInvalidRequest);
    let removed = mock
        .assets()
        .remove_content(AssetId::new(&asset.id))
        .await
        .unwrap();
    assert_eq!(history_types(&removed).last(), Some(&ContentRemoved));
}

/// A decision agreeing with the one a queued review waits on settles the review without
/// changing the asset: `applied` is false.
#[tokio::test]
async fn agreeing_with_a_queued_review_records_an_unapplied_decision() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock.assets().classify(named("post")).await.unwrap();
    mock.assets()
        .request_review(RequestAssetReview::new(&asset.id))
        .await
        .unwrap();
    let kept = mock
        .assets()
        .decide(DecideAsset::new(
            &asset.id,
            AssetModerationDecision::Allowed,
            "Fine",
        ))
        .await
        .unwrap();
    let entry = kept.classification.moderation.history.last().unwrap();
    assert_eq!(
        (
            &entry.entry_type,
            entry.applied,
            &kept.classification.moderation.pending_review
        ),
        (&AssetHistoryEntryType::Decided, Some(false), &None)
    );
    assert_eq!(
        fact(
            &events_of(&mock, "asset.review-completed")[0],
            "applied-to-asset"
        ),
        &json!(false)
    );
}

/// `since` starts the feed at that time instead of now, and can't be sent with a cursor.
#[tokio::test]
async fn the_events_feed_starts_from_since() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock.assets().classify(named("post")).await.unwrap();
    let all = mock
        .events()
        .list(ListEvents::new().since(0))
        .await
        .unwrap();
    assert_eq!(
        all.items.first().map(|event| (
            &event.event_type,
            event.resource.as_ref().map(|r| r.id.as_str())
        )),
        Some((&EventType::AssetUploaded, Some(asset.id.as_str())))
    );
    let later = all.items[1].created_at;
    let page = mock
        .events()
        .list(ListEvents::new().since(later))
        .await
        .unwrap();
    assert_eq!(page.items, all.items[1..]);
    assert_eq!(
        mock.requests().last().unwrap().query,
        [("since".to_owned(), later.to_string())]
    );
}

/// A settings patch changes only what it names and keeps the rest.
#[tokio::test]
async fn project_settings_patch_keeps_what_it_leaves_out() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let full = ProjectSettingsDefinition::new()
        .retain_content(true)
        .block_unmoderated_assets(true);
    mock.projects()
        .replace_settings(ReplaceProjectSettings::new(full))
        .await
        .unwrap();
    let patched = mock
        .projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new().block_unmoderated_assets(false),
        ))
        .await
        .unwrap();
    assert_eq!(
        (
            patched.settings.retain_content,
            patched.settings.block_unmoderated_assets
        ),
        (true, false)
    );
    assert_eq!(
        mock.requests().last().unwrap().json(),
        Some(json!({"settings": {"blockUnmoderatedAssets": false}}))
    );
}

/// The author rule and bot and spam signals read with the API's defaults, and a patch of one
/// signal's members keeps the rest of it and the other signal.
#[tokio::test]
async fn project_settings_author_signals_merge_with_their_defaults() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let initial = mock.projects().retrieve_settings().await.unwrap().settings;
    assert_eq!(
        (
            initial.author_rules.enabled,
            initial.author_rules.strikes,
            initial.author_signals.velocity.enabled,
            initial.author_signals.repetition.copies,
        ),
        (false, 3, false, 5)
    );
    let patched = mock
        .projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new()
                .author_rules(AuthorRulesPatch::new().enabled(true).strikes(2))
                .author_signals(
                    AuthorSignalRulesPatch::new()
                        .velocity(VelocitySignalRulePatch::new().enabled(true).uploads(5)),
                ),
        ))
        .await
        .unwrap()
        .settings;
    assert_eq!(
        mock.requests().last().unwrap().json(),
        Some(json!({"settings": {
            "authorRules": {"enabled": true, "strikes": 2},
            "authorSignals": {"velocity": {"enabled": true, "uploads": 5}},
        }}))
    );
    let mut expected = initial.clone();
    expected.author_rules.enabled = true;
    expected.author_rules.strikes = 2;
    expected.author_signals.velocity.enabled = true;
    expected.author_signals.velocity.uploads = 5;
    assert_eq!(patched, expected);
    // `null` returns them to their defaults.
    let cleared = mock
        .projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new()
                .clear_author_rules()
                .clear_author_signals(),
        ))
        .await
        .unwrap()
        .settings;
    assert_eq!(cleared, initial);
}

/// A long-poll retrieve sends `waitFor` and `waitTimeout`; a wait over 30 seconds is refused
/// before anything is sent.
#[tokio::test]
async fn retrieve_asks_calmlens_to_hold_the_response() {
    assert!(RetrieveAsset::new("a")
        .wait_duration(std::time::Duration::from_millis(1500))
        .is_err());
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock.assets().create(named("post")).await.unwrap();
    mock.assets()
        .retrieve(
            RetrieveAsset::new(&asset.id)
                .wait_for(AssetWaitFor::Decision)
                .wait_duration(std::time::Duration::from_secs(30))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(
        mock.requests().last().unwrap().query,
        [
            ("waitFor".to_owned(), "decision".to_owned()),
            ("waitTimeout".to_owned(), "30".to_owned())
        ]
    );
    // A wait over the API's longest is sent for the API to refuse.
    let sent = mock.requests().len();
    let error = mock
        .assets()
        .retrieve(RetrieveAsset::new(&asset.id).wait_timeout(31))
        .await
        .unwrap_err();
    assert_eq!(
        (
            error.status().map(|status| status.as_u16()),
            mock.requests().len()
        ),
        (Some(400), sent + 1)
    );
    assert_eq!(
        mock.last_request().unwrap().query_param("waitTimeout"),
        Some("31")
    );
}

/// A URL signed locally with the API key is served by the mock CDN; a tampered grant is not.
#[tokio::test]
async fn the_mock_cdn_serves_urls_signed_with_the_api_key() {
    let share = MockApiKeyGrant {
        actions: vec!["assets:share".into()],
        ..MockApiKeyGrant::default()
    };
    let mock =
        MockServerClient::in_memory(options().api_key(create_mock_api_key(&[share]))).unwrap();
    let asset = mock
        .assets()
        .classify(kept("a.png", b"png").visibility(Visibility::Private))
        .await
        .unwrap();
    let sent = mock.requests().len();
    let signed = mock
        .cdn()
        .sign_asset_url(
            SignAssetUrlOptions::new()
                .asset_id(&asset.id)
                .resource(CdnResource::Original),
        )
        .unwrap();
    assert_eq!(mock.requests().len(), sent, "signing sends no request");
    assert_eq!(mock.fetch_cdn(&signed.url).await.unwrap().status(), 200);
    // A grant whose signature doesn't match its payload.
    let tampered = signed.url.replacen("sig_azEu", "sig_azEv", 1);
    assert_ne!(tampered, signed.url);
    let refused = mock.fetch_cdn(&tampered).await.unwrap();
    assert_ne!(refused.status(), 200);
}

#[tokio::test]
async fn the_mock_cdn_checks_transform_bound_grants() {
    let share = MockApiKeyGrant {
        actions: vec!["assets:share".into()],
        ..MockApiKeyGrant::default()
    };
    let mock =
        MockServerClient::in_memory(options().api_key(create_mock_api_key(&[share]))).unwrap();
    let asset = mock
        .assets()
        .classify(kept("a.png", b"png").visibility(Visibility::Private))
        .await
        .unwrap();
    let signed = mock
        .cdn()
        .sign_asset_url(
            SignAssetUrlOptions::new()
                .asset_id(&asset.id)
                .transform("width=640,overlays.0.text=Sample"),
        )
        .unwrap();
    assert_eq!(mock.fetch_cdn(&signed.url).await.unwrap().status(), 200);
    let (base, _) = signed.url.split_once("/rendered/").unwrap();
    for allowed in [
        format!("{base}/rendered/width=640,overlays.0.text=Sample,format=webp,dpr=2"),
        format!("{base}/info"),
    ] {
        assert_eq!(
            mock.fetch_cdn(&allowed).await.unwrap().status(),
            200,
            "{allowed}"
        );
    }
    for denied in [
        format!("{base}/rendered/width=640"),
        format!("{base}/rendered"),
        format!("{base}/rendered/@sm"),
        format!("{base}/original"),
        format!("{base}/preview/width=640,overlays.0.text=Sample"),
    ] {
        let response = mock.fetch_cdn(&denied).await.unwrap();
        assert_eq!(response.status(), 403, "{denied}");
        let body: serde_json::Value =
            serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
        assert_eq!(
            body["code"],
            ErrorCode::SignedUrlNotGranted.as_str(),
            "{denied}"
        );
    }
}

/// Text is named after its external ID unless it has a name.
#[tokio::test]
async fn text_is_named_after_its_external_id() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let asset = mock
        .text()
        .classify(ClassifyText::new("hi").external_id("comment-7"))
        .await
        .unwrap();
    assert_eq!(asset.name, "comment-7");
    let sent = |request: &calmlens::testing::Request| {
        serde_json::from_slice::<serde_json::Value>(&request.body).unwrap()["name"].clone()
    };
    // An empty external ID doesn't count, so the text is named `text`; a name always wins.
    let _ = mock
        .text()
        .classify(ClassifyText::new("hi").external_id(""))
        .await;
    assert_eq!(sent(mock.requests().last().unwrap()), json!("text"));
    let asset = mock
        .text()
        .classify(
            ClassifyText::new("hi")
                .name("Reply")
                .external_id("comment-8"),
        )
        .await
        .unwrap();
    assert_eq!(asset.name, "Reply");
}

/// Like the API, link detection lists a text asset's links, with no QR codes.
#[tokio::test]
async fn link_detection_lists_a_text_assets_links() {
    let link: DetectedLink =
        serde_json::from_value(json!({"url": "https://example.com", "source": "text"})).unwrap();
    let decision = MockDecision::new(MockOutcome::Allowed)
        .with_link_detection(&[], std::slice::from_ref(&link));
    let mock = MockServerClient::in_memory(
        options().moderate(move |_: &MockModerationInput| decision.clone()),
    )
    .unwrap();
    let asset = mock
        .text()
        .classify(ClassifyText::new("see example.com"))
        .await
        .unwrap();
    let found = asset.classification.link_detection.unwrap();
    assert_eq!(
        (found.links, found.qr_codes),
        (Some(vec![link]), Some(vec![]))
    );
}

/// An upload's error names its Idempotency-Key and external ID, so the caller can find out
/// whether it landed; so does an API error, and a read's error has no key.
#[tokio::test]
async fn an_upload_error_names_its_key_and_external_id() {
    let mock = MockServerClient::in_memory(options().max_retries(0)).unwrap();
    mock.fail_next_request(MockFailure::Timeout, MockFailureOptions::new())
        .unwrap();
    let error = mock
        .text()
        .classify(
            ClassifyText::new("hi")
                .external_id("comment-7")
                .idempotency_key("key-1"),
        )
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::Timeout);
    assert_eq!(
        (error.idempotency_key(), error.external_id()),
        (Some("key-1"), Some("comment-7"))
    );
    assert!(!error.details().contains_key("idempotencyKey"));
    mock.fail_next_request(
        MockFailure::Api(ErrorCode::AssetDuplicateExternalId),
        MockFailureOptions::new(),
    )
    .unwrap();
    let error = mock
        .text()
        .classify(ClassifyText::new("hi"))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetDuplicateExternalId);
    assert_eq!(error.external_id(), None);
    let key = mock
        .requests()
        .last()
        .unwrap()
        .headers
        .get("idempotency-key")
        .cloned();
    assert!(key.is_some());
    assert_eq!(error.idempotency_key(), key.as_deref());
    mock.fail_next_request(MockFailure::Timeout, MockFailureOptions::new())
        .unwrap();
    let error = mock
        .assets()
        .retrieve(RetrieveAsset::new("asset_1"))
        .await
        .unwrap_err();
    assert_eq!(
        (error.code(), error.idempotency_key()),
        (&ErrorCode::Timeout, None)
    );
}

/// A browser upload through an uploader arrives as CalmLens receives it: a token uploader needs
/// a token for it, the token's external ID is the asset's, the asset records the uploader's site,
/// and a token uploads one asset.
#[tokio::test]
async fn receives_browser_uploads_through_an_uploader() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    mock.projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new().native_apps(true),
        ))
        .await
        .unwrap();
    let uploaders = mock
        .uploaders()
        .ensure(EnsureUploaders::new(vec![UploaderDefinition::new(
            "avatar", "Avatar",
        )
        .visibility(Visibility::Public)]))
        .await
        .unwrap();
    let avatar = uploaders.uploaders[0].id.clone();
    let png = MockUploaderUpload::new(&avatar, "me.png", "image/png", b"png".to_vec());
    let error = mock.receive_uploader_upload(png.clone()).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ClientTokenRequired);
    let token = mock
        .client_tokens()
        .sign(
            SignClientToken::new()
                .upload(ClientTokenUpload::new(&avatar).external_id("user-42"))
                .author(ClientTokenAuthor::new("author-42")),
        )
        .unwrap();
    let with_token = png.clone().client_token(token.token);
    let asset = mock
        .receive_uploader_upload(with_token.clone())
        .await
        .unwrap();
    assert_eq!(
        (
            asset.external_id.as_deref(),
            asset.author_id.as_deref(),
            &asset.visibility,
            asset.uploader_id.as_deref(),
        ),
        (
            Some("user-42"),
            Some("author-42"),
            &Visibility::Public,
            Some(avatar.as_str()),
        )
    );
    let error = mock.receive_uploader_upload(with_token).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ClientTokenUsed);
    let reusable = mock
        .client_tokens()
        .sign(SignClientToken::new().upload(ClientTokenUpload::new(&avatar).single_use(false)))
        .unwrap();
    mock.receive_uploader_upload(png.clone().client_token(reusable.token.clone()))
        .await
        .unwrap();
    mock.receive_uploader_upload(png.client_token(reusable.token))
        .await
        .unwrap();
    let overlong = mock
        .client_tokens()
        .sign(
            SignClientToken::new()
                .upload(ClientTokenUpload::new(&avatar))
                .expires_in(3601),
        )
        .unwrap_err();
    assert_eq!(overlong.code(), &ErrorCode::InvalidArgument);
}

/// A browser upload whose token names a bundle joins it as a sub-asset, taking the bundle's
/// visibility over the uploader's and waiting for the bundle's decision; a browser can't name a
/// bundle its token doesn't.
#[tokio::test]
async fn browser_uploads_join_the_bundle_their_token_names() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    mock.projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new().native_apps(true),
        ))
        .await
        .unwrap();
    let uploaders = mock
        .uploaders()
        .ensure(EnsureUploaders::new(vec![UploaderDefinition::new(
            "photos", "Photos",
        )
        .visibility(Visibility::Public)]))
        .await
        .unwrap();
    let photos = uploaders.uploaders[0].id.clone();
    let bundle = mock
        .assets()
        .create(SubmitAsset::bundle("Post"))
        .await
        .unwrap();
    let png = MockUploaderUpload::new(&photos, "me.png", "image/png", b"png".to_vec());
    let token = mock
        .client_tokens()
        .sign(SignClientToken::new().upload(ClientTokenUpload::new(&photos)))
        .unwrap();
    let error = mock
        .receive_uploader_upload(png.clone().client_token(token.token).parent_id(&bundle.id))
        .await
        .unwrap_err();
    assert_eq!(
        (error.code(), error.details().get("field")),
        (
            &ErrorCode::UploaderFieldNotAllowed,
            Some(&json!("parentId"))
        )
    );
    let token = mock
        .client_tokens()
        .sign(SignClientToken::new().upload(ClientTokenUpload::new(&photos).parent_id(&bundle.id)))
        .unwrap();
    let sub_asset = mock
        .receive_uploader_upload(png.client_token(token.token))
        .await
        .unwrap();
    assert_eq!(
        (
            sub_asset.parent_id.as_deref(),
            &sub_asset.visibility,
            &sub_asset.classification.moderation.decision
        ),
        (Some(bundle.id.as_str()), &Visibility::Private, &None)
    );
}

/// An uploader upload checks the request's origin against the project's `origins` and
/// `native_apps` settings, refusing disallowed origins with `403 uploader/origin-not-allowed`
/// without consuming the upload token.
#[tokio::test]
async fn uploader_uploads_enforce_project_origins_and_native_apps() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let uploaders = mock
        .uploaders()
        .ensure(EnsureUploaders::new(vec![UploaderDefinition::new(
            "avatar", "Avatar",
        )]))
        .await
        .unwrap();
    let avatar = uploaders.uploaders[0].id.clone();
    let png = MockUploaderUpload::new(&avatar, "me.png", "image/png", b"png".to_vec());

    mock.projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new().allow_uploads_from_any_origin(true),
        ))
        .await
        .unwrap();
    let open_token = mock
        .client_tokens()
        .sign(SignClientToken::new().upload(ClientTokenUpload::new(&avatar)))
        .unwrap();
    let first = mock
        .receive_uploader_upload(
            png.clone()
                .client_token(open_token.token)
                .origin("https://anywhere.example"),
        )
        .await
        .unwrap();
    assert_eq!(first.uploader_id.as_deref(), Some(avatar.as_str()));

    mock.projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new()
                .allow_uploads_from_any_origin(false)
                .origins(["https://app.example.com", "http://localhost:*"])
                .native_apps(false),
        ))
        .await
        .unwrap();

    // Disallowed origin fails with 403 uploader/origin-not-allowed and leaves the token unused.
    let reusable_token = mock
        .client_tokens()
        .sign(SignClientToken::new().upload(ClientTokenUpload::new(&avatar)))
        .unwrap();
    let refused = mock
        .receive_uploader_upload(
            png.clone()
                .client_token(reusable_token.token.clone())
                .origin("https://evil.example"),
        )
        .await
        .unwrap_err();
    assert_eq!(
        (
            refused.code(),
            refused.status().map(|status| status.as_u16())
        ),
        (&ErrorCode::UploaderOriginNotAllowed, Some(403))
    );

    // Omitted origin is refused while native_apps is false.
    let omitted = mock
        .receive_uploader_upload(png.clone().client_token(reusable_token.token.clone()))
        .await
        .unwrap_err();
    assert_eq!(
        (
            omitted.code(),
            omitted.status().map(|status| status.as_u16())
        ),
        (&ErrorCode::UploaderOriginNotAllowed, Some(403))
    );

    // Allowed exact origin (case-insensitive) succeeds with the same unconsumed token.
    let allowed = mock
        .receive_uploader_upload(
            png.clone()
                .client_token(reusable_token.token)
                .origin("https://APP.example.com"),
        )
        .await
        .unwrap();
    assert_eq!(allowed.uploader_id.as_deref(), Some(avatar.as_str()));

    // Loopback :* matches any port and no port.
    for local_origin in ["http://localhost:5173", "http://localhost"] {
        let token = mock
            .client_tokens()
            .sign(SignClientToken::new().upload(ClientTokenUpload::new(&avatar)))
            .unwrap();
        let asset = mock
            .receive_uploader_upload(png.clone().client_token(token.token).origin(local_origin))
            .await
            .unwrap();
        assert_eq!(asset.uploader_id.as_deref(), Some(avatar.as_str()));
    }

    // Enabling native_apps allows omitted origin while still refusing disallowed browser origins.
    mock.projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new().native_apps(true),
        ))
        .await
        .unwrap();
    let app_token = mock
        .client_tokens()
        .sign(SignClientToken::new().upload(ClientTokenUpload::new(&avatar)))
        .unwrap();
    let still_refused = mock
        .receive_uploader_upload(
            png.clone()
                .client_token(app_token.token.clone())
                .origin("https://evil.example"),
        )
        .await
        .unwrap_err();
    assert_eq!(still_refused.code(), &ErrorCode::UploaderOriginNotAllowed);

    #[allow(deprecated)]
    let deprecated_upload = png.upload_token(app_token.token);
    let from_native_app = mock
        .receive_uploader_upload(deprecated_upload)
        .await
        .unwrap();
    assert_eq!(
        from_native_app.uploader_id.as_deref(),
        Some(avatar.as_str())
    );
}

/// An imported guest known only by their email address is the author of that address with an
/// `athr_` ID, and an author needs an ID, an email address or both.
#[tokio::test]
async fn imports_a_guest_by_email_and_refuses_an_author_with_neither() {
    let mock = MockServerClient::in_memory(MockOptions::new()).unwrap();
    let line = |id: &str, author: DiscussionImportAuthor| {
        DiscussionImportLine::new(
            id,
            DiscussionImportThread::new("post-1"),
            author,
            "Hello",
            1_765_000_000_000,
        )
    };
    let guest = DiscussionImportAuthor::guest("Guest", "Guest@Example.com");
    let imported = mock
        .discussions()
        .import(ImportDiscussions::new(vec![line("c1", guest)]))
        .await
        .unwrap();
    assert_eq!(imported.imported, 1);
    let authors = mock
        .authors()
        .list(ListAuthors::new().email("guest@example.com"))
        .await
        .unwrap();
    let profiles: Vec<_> = authors
        .items
        .iter()
        .map(|author| {
            assert!(author.author_id.starts_with("athr_"));
            let profile = author.profile.as_ref().unwrap();
            (profile.name.clone(), profile.email.clone())
        })
        .collect();
    assert_eq!(
        profiles,
        vec![("Guest".to_owned(), Some("guest@example.com".to_owned()))]
    );

    let mut nobody = DiscussionImportAuthor::guest("Nobody", "x@example.com");
    nobody.email = Default::default();
    let error = mock
        .discussions()
        .import(ImportDiscussions::new(vec![line("c2", nobody)]))
        .await
        .unwrap_err();
    assert_eq!(
        (
            &error.details()["issues"][0]["path"],
            &error.details()["issues"][0]["code"]
        ),
        (
            &json!("posts.0.author.id"),
            &json!(ErrorCode::ValidationInvalidValue.as_str())
        )
    );
}

/// Discussion attachments default off on a project, toggle through `DiscussionSettingsPatch`,
/// and validate up to 4 http(s) URLs on discussion imports while returning empty `attachments`
/// lists.
#[tokio::test]
async fn discussion_attachments_setting_and_import_validation() {
    let mock = MockServerClient::in_memory(MockOptions::new()).unwrap();
    let site = mock.projects().retrieve_settings().await.unwrap();
    assert!(!site.settings.discussions.attachments);
    assert_eq!(site.attachment_uploader_id, None);

    let updated = mock
        .projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new()
                .discussions(DiscussionSettingsPatch::new().attachments(true)),
        ))
        .await
        .unwrap();
    assert!(updated.settings.discussions.attachments);
    assert_eq!(updated.attachment_uploader_id, None);

    let four = vec![
        DiscussionImportAttachment::new("https://example.com/1.png"),
        DiscussionImportAttachment::new("http://example.com/2.mp4"),
        DiscussionImportAttachment::new("https://example.com/3.jpg"),
        DiscussionImportAttachment::new("https://example.com/4.webp"),
    ];
    let import_line = |id: &str, attachments: Vec<DiscussionImportAttachment>| {
        DiscussionImportLine::new(
            id,
            DiscussionImportThread::new("post-1"),
            DiscussionImportAuthor::new("u-1", "Ada"),
            "Look at these",
            1_765_000_000_000,
        )
        .attachments(attachments)
    };
    let imported = mock
        .discussions()
        .import(ImportDiscussions::new(vec![import_line(
            "c1",
            four.clone(),
        )]))
        .await
        .unwrap();
    assert_eq!(imported.imported, 1);

    let listed = mock.posts().list(ListPosts::new()).await.unwrap();
    assert_eq!(listed.items.len(), 1);
    assert!(listed.items[0].attachments.is_empty());
    let retrieved = mock
        .posts()
        .retrieve(PostId::new(&listed.items[0].id))
        .await
        .unwrap();
    assert!(retrieved.attachments.is_empty());
    let exported = mock
        .authors()
        .export(AuthorId::new(&listed.items[0].author.author_id))
        .await
        .unwrap();
    assert_eq!(exported.posts.len(), 1);
    assert!(exported.posts[0].attachments.is_empty());

    let expect_issue = |error: calmlens::Error, path: &str, code: ErrorCode| {
        assert_eq!(error.code(), &ErrorCode::ValidationInvalidRequest);
        assert_eq!(
            (
                &error.details()["issues"][0]["path"],
                &error.details()["issues"][0]["code"]
            ),
            (&json!(path), &json!(code.as_str()))
        );
    };

    let mut five = four;
    five.push(DiscussionImportAttachment::new("https://example.com/5.png"));
    let err = mock
        .discussions()
        .import(ImportDiscussions::new(vec![import_line("c2", five)]))
        .await
        .unwrap_err();
    expect_issue(err, "posts.0.attachments", ErrorCode::ValidationTooBig);

    let err = mock
        .discussions()
        .import(ImportDiscussions::new(vec![import_line(
            "c3",
            vec![DiscussionImportAttachment::new("ftp://example.com/1.png")],
        )]))
        .await
        .unwrap_err();
    expect_issue(
        err,
        "posts.0.attachments.0.url",
        ErrorCode::ValidationInvalidFormat,
    );

    let err = mock
        .request(
            http::Method::POST,
            &format!("/projects/{}/discussion-imports", site.project_id),
            Some(&json!({
                "posts": [{
                    "id": "c4",
                    "thread": { "key": "post-1" },
                    "author": { "id": "u-1", "name": "Ada" },
                    "body": "Missing url",
                    "createdAt": 1_765_000_000_000_u64,
                    "attachments": [{}],
                }],
            })),
        )
        .await
        .unwrap_err();
    expect_issue(
        err,
        "posts.0.attachments.0.url",
        ErrorCode::ValidationInvalidType,
    );

    let err = mock
        .request(
            http::Method::POST,
            &format!("/projects/{}/discussion-imports", site.project_id),
            Some(&json!({
                "posts": [{
                    "id": "c5",
                    "thread": { "key": "post-1" },
                    "author": { "id": "u-1", "name": "Ada" },
                    "body": "Null url",
                    "createdAt": 1_765_000_000_000_u64,
                    "attachments": [{ "url": null }],
                }],
            })),
        )
        .await
        .unwrap_err();
    expect_issue(
        err,
        "posts.0.attachments.0.url",
        ErrorCode::ValidationInvalidType,
    );
}

#[tokio::test]
async fn uploader_and_metadata_field_crud_and_field_type_enforcement() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let created = mock
        .uploaders()
        .create(
            CreateUploader::new("avatars", "Avatars")
                .visibility(Visibility::Public)
                .allow_overwrite(true),
        )
        .await
        .unwrap();
    assert_eq!(
        created.last_response().unwrap().status,
        http::StatusCode::CREATED
    );
    assert_eq!(created.revision, 1);

    let retrieved = mock
        .uploaders()
        .retrieve(UploaderId::new(&created.id))
        .await
        .unwrap();
    assert_eq!(retrieved.id, created.id);

    let updated = mock
        .uploaders()
        .update(
            UpdateUploader::new(&created.id)
                .revision(1)
                .name("User Avatars")
                .enabled(false),
        )
        .await
        .unwrap();
    assert_eq!(updated.name, "User Avatars");
    assert!(!updated.enabled);
    assert_eq!(updated.revision, 2);

    let field = mock
        .metadata_fields()
        .create(CreateMetadataField::new(
            "publishedDate",
            "Published",
            MetadataFieldType::Date,
        ))
        .await
        .unwrap();
    assert_eq!(
        field.last_response().unwrap().status,
        http::StatusCode::CREATED
    );
    assert_eq!(field.icon, MetadataFieldIcon::Tag);
    assert_eq!(field.color, "#64748b");

    let fetched = mock
        .metadata_fields()
        .retrieve(MetadataFieldId::new("publishedDate"))
        .await
        .unwrap();
    assert_eq!(fetched.id, "publishedDate");

    let patched_field = mock
        .metadata_fields()
        .update(
            UpdateMetadataField::new("publishedDate")
                .title("Release Date")
                .icon(MetadataFieldIcon::Link)
                .color("#0ea5e9"),
        )
        .await
        .unwrap();
    assert_eq!(patched_field.title, "Release Date");
    assert_eq!(patched_field.icon, MetadataFieldIcon::Link);
    assert_eq!(patched_field.color, "#0ea5e9");

    // Declared metadata field types are enforced across create, update and batch update-metadata.
    let mut bad_meta = serde_json::Map::new();
    bad_meta.insert("publishedDate".into(), json!("not-a-date"));
    let err = mock
        .assets()
        .classify(
            SubmitAsset::new("post", Content::text("hi"))
                .alt_text("  A helpful caption  ")
                .metadata(bad_meta),
        )
        .await
        .unwrap_err();
    assert_eq!(err.code(), &ErrorCode::ValidationInvalidRequest);

    let mut good_meta = serde_json::Map::new();
    good_meta.insert("publishedDate".into(), json!("2026-04-01"));
    let asset = mock
        .assets()
        .classify(
            SubmitAsset::new("post", Content::text("hi"))
                .alt_text("  A helpful caption  ")
                .metadata(good_meta),
        )
        .await
        .unwrap();
    assert_eq!(asset.alt_text.as_deref(), Some("A helpful caption"));
    assert_eq!(
        asset.metadata.get("publishedDate"),
        Some(&json!("2026-04-01"))
    );

    // Batch set-visibility and update-metadata.
    let mut batch_meta = serde_json::Map::new();
    batch_meta.insert("publishedDate".into(), json!("not-a-date"));
    let bad_batch = mock
        .assets()
        .batch(
            BatchAssets::new(vec![asset.id.clone()], AssetBatchOperation::UpdateMetadata)
                .metadata(batch_meta),
        )
        .await
        .unwrap_err();
    assert_eq!(bad_batch.code(), &ErrorCode::ValidationInvalidRequest);

    mock.assets()
        .batch(
            BatchAssets::new(vec![asset.id.clone()], AssetBatchOperation::SetVisibility)
                .visibility(Visibility::Public),
        )
        .await
        .unwrap();
    let after = mock
        .assets()
        .retrieve(RetrieveAsset::new(&asset.id))
        .await
        .unwrap();
    assert_eq!(after.visibility, Visibility::Public);
}

#[tokio::test]
async fn timeline_route_events_since_zero_search_cursor_signals_and_webhooks() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let folder = mock
        .folders()
        .create(CreateFolder::new("Searchable"))
        .await
        .unwrap();

    for i in 1..=3 {
        mock.assets()
            .create(
                SubmitAsset::new(
                    format!("alpha-{i}"),
                    Content::text(format!("alpha body {i}")),
                )
                .folder_id(&folder.id)
                .author_id("author-1"),
            )
            .await
            .unwrap();
    }

    // Events list defaults to since=0 when cursor & since are omitted.
    let events = mock.events().list(ListEvents::default()).await.unwrap();
    assert_eq!(events.items.len(), 3);

    // Search pagination with folder_id, accept, page_size, cursor, next_cursor, has_more.
    let page1 = mock
        .assets()
        .search(
            SearchAssets::new("alpha")
                .folder_id(&folder.id)
                .accept("text/*")
                .page_size(2),
        )
        .await
        .unwrap();
    assert_eq!(page1.items.len(), 2);
    assert!(page1.has_more);
    let cursor = page1.next_cursor.clone().unwrap();

    let page2 = mock
        .assets()
        .search(
            SearchAssets::new("alpha")
                .folder_id(&folder.id)
                .accept("text/*")
                .page_size(2)
                .cursor(cursor),
        )
        .await
        .unwrap();
    assert_eq!(page2.items.len(), 1);
    assert!(!page2.has_more);
    assert_eq!(page2.next_cursor, None);

    // Authors signals take ListAuthorSignals and send pageSize.
    let signals = mock
        .authors()
        .list_signals(ListAuthorSignals::new("author-1").page_size(10))
        .await
        .unwrap();
    assert!(signals.items.is_empty());

    // Timeline uses /assets/:id/timeline (not project-scoped).
    let timeline = mock
        .assets()
        .list_timeline(ListTimeline::new(&page1.items[0].asset.id))
        .await
        .unwrap();
    assert!(timeline.items.is_empty());
    assert_eq!(
        mock.requests().last().unwrap().path,
        format!("/assets/{}/timeline", page1.items[0].asset.id)
    );

    // Webhook header helper signs raw payload.
    let headers =
        calmlens::create_webhook_headers(br#"{"ok":true}"#, "dlv_1", 1_700_000_000, "whsec_test")
            .unwrap();
    assert!(headers.contains_key(calmlens::WEBHOOK_SIGNATURE_HEADER));
}

#[tokio::test]
async fn plaintext_document_serves_rendered_utf8_without_model_rendered_field() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let note = mock
        .assets()
        .classify(
            SubmitAsset::new(
                "note.md",
                Content::bytes(
                    b"Hello, world!".as_slice(),
                    "text/markdown; charset=iso-8859-1",
                ),
            )
            .processing_options(ProcessingOptions::new().retain_content(true))
            .visibility(Visibility::Private),
        )
        .await
        .unwrap();
    assert_eq!(note.asset_type, AssetType::PlaintextDocument);
    assert!(note.content.rendered.is_none());

    let signed = mock
        .cdn()
        .sign_asset_url(
            SignAssetUrlOptions::new()
                .asset_id(&note.id)
                .resource(CdnResource::Rendered),
        )
        .unwrap();
    let fetched = mock.fetch_cdn(&signed.url).await.unwrap();
    assert_eq!(fetched.status().as_u16(), 200);
    assert_eq!(
        fetched.headers()["content-type"],
        "text/markdown; charset=utf-8"
    );
    assert_eq!(fetched.bytes().await.unwrap().as_ref(), b"Hello, world!");

    let public_note = mock
        .assets()
        .classify(
            SubmitAsset::new("public.txt", Content::text("Public note"))
                .processing_options(ProcessingOptions::new().retain_content(true))
                .visibility(Visibility::Public),
        )
        .await
        .unwrap();
    let served = mock
        .cdn()
        .serve(
            CdnRequest::new()
                .asset_id(&public_note.id)
                .resource(CdnResource::Rendered),
        )
        .await
        .unwrap();
    assert_eq!(served.status().as_u16(), 200);
    assert_eq!(
        served.headers()["content-type"],
        "text/plain; charset=utf-8"
    );
    assert_eq!(served.bytes().await.unwrap().as_ref(), b"Public note");

    let rejected = mock
        .cdn()
        .serve(
            CdnRequest::new()
                .asset_id(&public_note.id)
                .resource(CdnResource::Rendered)
                .transform("width=10"),
        )
        .await
        .unwrap();
    assert_eq!(rejected.status().as_u16(), 400);
    let body: serde_json::Value = serde_json::from_slice(&rejected.bytes().await.unwrap()).unwrap();
    assert_eq!(body["code"], "transform/invalid");

    let preview = mock
        .cdn()
        .serve(
            CdnRequest::new()
                .asset_id(&public_note.id)
                .resource(CdnResource::Preview),
        )
        .await
        .unwrap();
    assert_eq!(preview.status().as_u16(), 404);
    let body: serde_json::Value = serde_json::from_slice(&preview.bytes().await.unwrap()).unwrap();
    assert_eq!(body["code"], "asset/no-rendered-version");
}

#[tokio::test]
async fn filtered_versions() {
    let mock = MockServerClient::in_memory(options()).unwrap();
    let assets = mock.assets();
    let first = assets
        .classify(named("one").external_id("post"))
        .await
        .unwrap();
    let next = assets
        .create_version(named("two").external_id("post"))
        .await
        .unwrap();
    assert_ne!(first.id, next.id);
    assert!(next.is_processing());
    assert_eq!(first.decision(), Some(&AssetModerationDecision::Allowed));
    let filter = calmlens::AssetFilter::decision().eq(AssetModerationDecision::Allowed);
    let page = assets.list(ListAssets::new().filter(filter)).await.unwrap();
    assert_eq!(
        page.items.iter().map(|a| &a.id).collect::<Vec<_>>(),
        vec![&first.id]
    );
    let error = assets
        .wait_for_delivery(
            WaitForDecision::new(first.id).timeout(std::time::Duration::ZERO),
            DeliveryResource::Preview,
        )
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::Timeout);
}
