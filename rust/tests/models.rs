//! Typed decoding and encoding of nested response and request models.
mod common;
use calmlens::models::*;
use common::complete;
use serde_json::json;

#[test]
fn an_hls_stream_reads_its_status_and_reason() {
    let hls: AssetHls = serde_json::from_value(
        json!({"status":"unavailable","reason":"allowance-used","renditions":[]}),
    )
    .unwrap();
    assert_eq!(hls.status, "unavailable");
    assert_eq!(hls.reason, Some(AssetHlsUnavailableReason::AllowanceUsed));
    assert!(hls.renditions.is_empty());
}

#[test]
fn an_hls_stream_decodes_into_typed_renditions() {
    let hls: AssetHls = serde_json::from_value(complete::<AssetHls>(json!({"renditions":[{"kind":"video","width":1280,"height":720,"bandwidth":2500000,"codecs":"avc1.64001f"},{"kind":"audio","width":null,"height":null,"bandwidth":128000,"codecs":"mp4a.40.2"}]}))).unwrap();
    let summary: Vec<_> = hls
        .renditions
        .iter()
        .map(|r| (&r.kind, r.width, r.height, r.bandwidth, r.codecs.as_str()))
        .collect();
    assert_eq!(
        summary,
        [
            (
                &AssetHlsRenditionKind::Video,
                Some(1280),
                Some(720),
                2_500_000,
                "avc1.64001f"
            ),
            (
                &AssetHlsRenditionKind::Audio,
                None,
                None,
                128_000,
                "mp4a.40.2"
            ),
        ]
    );
}

#[test]
fn asset_nested_fields_decode_into_typed_models() {
    let wire = json!({"id":"asset-1","type":"image","content":{"status":"removed","removalReason":"parent-removed","updatedAt":6,"format":"image/png","extension":"png","sizeInBytes":42,"checksums":{"sha256":"abc","md5":null},"width":10,"height":20,"durationSeconds":null,"pageCount":null,"perceptualHash":"ph","perceptualHashQuality":87,"metadata":{"capturedAt":"2026-05-01T12:30:00","cameraMake":"Canon","cameraModel":null,"lensModel":null,"software":null,"creator":null,"copyright":null,"digitalSourceType":null,"containsLocation":true,"location":null},"rendered":{"kind":"image","format":"image/webp","width":10,"height":20},"preview":{"width":10,"height":20,"thumbhash":"th","averageColor":"#000"},"safetyHold":{"placedAt":1,"reason":"suspected-illegal-content","disposedAt":null},"extractedText":{"type":"document","id":"doc-1"}},"upload":{"status":"completed","updatedAt":5,"partsReceived":3},"classification":{"status":"completed","updatedAt":5,"moderation":{"history":[{"type":"moderated","at":5,"actor":{"type":"automated","id":null,"name":null},"decision":"limited","source":"policy","categories":["sexual"]},{"type":"reported","at":6,"actor":{"type":"api-key","id":"key-1","name":"Server"},"reviewId":"review-1","note":"spam bot","reporterId":"user-9"},{"type":"decided","at":7,"actor":{"type":"user","id":"user-1","name":"Ana"},"decision":"age-restricted","previousDecision":"limited","applied":true,"note":"confirmed","categories":["sexual"],"reviewId":"review-1","appealId":null}],"decision":"age-restricted","decidedBy":"reviewer","flaggedCategories":["sexual"],"automated":{"decision":"limited","source":"policy","policy":null,"rule":null,"explanationComplete":true,"categories":null,"flaggedCategories":[]},"review":{"decision":"age-restricted","categories":["sexual"],"note":"confirmed","at":7,"actor":{"type":"user","id":"user-1","name":"Ana"},"reviewId":"review-1","appealId":null},"regions":[{"region":"DE","status":"blocked","rule":"de-jmstv","category":"sexual"}],"timeline":{"segmentCount":3},"raw":{"categories":{"sexual":{"status":"evaluated","likelihood":"likely","score":0.9,"qualifiers":{"sexual-nudity":{"status":"evaluated","score":0.8,"likelihood":"possible"},"sexual-fictional":{"status":"not-evaluated","reason":"unavailable"}}},"violence":{"status":"not-evaluated","reason":"not-supported"}},"hashMatches":[{"source":"hash-list","hashListId":"list-1","hashListEntryId":"entry-1","distance":4,"action":"block"}]}},"completedAt":8,"linkDetection":{"status":"evaluated","qrCodes":[{"value":"https://example.com","box":{"left":0.1,"top":0.2,"width":0.3,"height":0.4}}],"links":[{"url":"https://example.com","source":"qr-code"}]},"aiGeneratedDetection":{"status":"evaluated","provenance":"ai-edited","signals":[{"kind":"c2pa","value":"trainedAlgorithmicMedia"}]},"ocr":{"status":"evaluated","textRegions":[{"box":{"left":0.5,"top":0.5,"width":0.1,"height":0.1},"personalInformation":true}]}}});
    let asset: Asset = serde_json::from_value(complete::<Asset>(wire)).unwrap();

    assert_eq!(asset.asset_type, AssetType::Image);
    assert_eq!(
        (
            &asset.classification.status,
            asset.classification.updated_at,
            asset.upload.parts_received
        ),
        (&AssetClassificationStatus::Completed, Some(5), Some(3))
    );
    let moderation = &asset.classification.moderation;
    let types: Vec<_> = moderation.history.iter().map(|e| &e.entry_type).collect();
    assert_eq!(
        types,
        [
            &AssetHistoryEntryType::Moderated,
            &AssetHistoryEntryType::Reported,
            &AssetHistoryEntryType::Decided
        ]
    );
    let (moderated, reported, decided) = (
        &moderation.history[0],
        &moderation.history[1],
        &moderation.history[2],
    );
    assert_eq!(
        (
            &moderated.actor.actor_type,
            &moderated.source,
            &moderated.categories
        ),
        (
            &ActorType::Automated,
            &Some(ModerationSource::Policy),
            &Some(vec![ClassificationCategory::Sexual])
        )
    );
    assert_eq!(
        (
            reported.review_id.as_deref(),
            reported.note.as_deref(),
            reported.reporter_id.as_deref(),
            reported.actor.name.as_deref()
        ),
        (
            Some("review-1"),
            Some("spam bot"),
            Some("user-9"),
            Some("Server")
        )
    );
    assert_eq!(
        (
            &moderation.decision,
            &decided.decision,
            &decided.previous_decision,
            decided.note.as_deref(),
            decided.at,
            decided.applied,
            asset.classification.completed_at
        ),
        (
            &Some(AssetModerationDecision::AgeRestricted),
            &Some(AssetModerationDecision::AgeRestricted),
            &Some(AssetModerationDecision::Limited),
            Some("confirmed"),
            7,
            Some(true),
            Some(8)
        )
    );
    assert_eq!(
        (
            &decided.actor.actor_type,
            decided.actor.id.as_deref(),
            decided.actor.name.as_deref(),
            decided.appeal_id.as_deref()
        ),
        (&ActorType::User, Some("user-1"), Some("Ana"), None)
    );
    assert_eq!(moderation.decided_by, Some(ModerationDecider::Reviewer));
    assert_eq!(
        moderation.flagged_categories,
        vec![ClassificationCategory::Sexual]
    );
    let automated = moderation.automated.as_ref().unwrap();
    assert_eq!(
        (
            &automated.decision,
            &automated.source,
            automated.flagged_categories.len()
        ),
        (
            &AssetModerationDecision::Limited,
            &Some(ModerationSource::Policy),
            0
        )
    );
    let review = moderation.review.as_ref().unwrap();
    assert_eq!(
        (
            &review.decision,
            &review.categories,
            review.note.as_deref(),
            review.at,
            review.actor.id.as_deref(),
            review.review_id.as_deref(),
            review.appeal_id.as_deref()
        ),
        (
            &AssetModerationDecision::AgeRestricted,
            &vec![ClassificationCategory::Sexual],
            Some("confirmed"),
            7,
            Some("user-1"),
            Some("review-1"),
            None
        )
    );
    let region = &moderation.regions[0];
    assert_eq!(
        (
            region.region.as_str(),
            &region.status,
            region.rule.as_str(),
            &region.category
        ),
        (
            "DE",
            &RegionalDecisionStatus::Blocked,
            "de-jmstv",
            &Some(ClassificationCategory::Sexual)
        )
    );
    assert!(asset.is_decided());
    let content = &asset.content;
    assert_eq!(
        (
            &content.status,
            &content.removal_reason,
            content.updated_at,
            content.format.as_deref(),
            content.extension.as_deref(),
            content.size_in_bytes
        ),
        (
            &AssetContentStatus::Removed,
            &Some(AssetContentRemovalReason::ParentRemoved),
            Some(6),
            Some("image/png"),
            Some("png"),
            Some(42)
        )
    );
    let checksums = content.checksums.as_ref().unwrap();
    assert_eq!(
        (checksums.sha256.as_deref(), checksums.md5.as_deref()),
        (Some("abc"), None)
    );
    assert_eq!(
        (
            content.width,
            content.height,
            content.perceptual_hash.as_deref(),
            content.perceptual_hash_quality
        ),
        (Some(10), Some(20), Some("ph"), Some(87))
    );
    let metadata = content.metadata.as_ref().unwrap();
    assert_eq!(
        (metadata.camera_make.as_deref(), metadata.contains_location),
        (Some("Canon"), true)
    );
    let rendered = content.rendered.as_ref().unwrap();
    assert_eq!(
        (&rendered.kind, rendered.format.as_str(), rendered.width),
        (&AssetRenderedKind::Image, "image/webp", Some(10))
    );
    let preview = content.preview.as_ref().unwrap();
    assert_eq!(
        (
            preview.height,
            preview.thumbhash.as_deref(),
            preview.average_color.as_deref()
        ),
        (Some(20), Some("th"), Some("#000"))
    );
    assert_eq!(
        content.safety_hold.as_ref().unwrap().reason,
        SafetyHoldReason::SuspectedIllegalContent
    );
    let text = content.extracted_text.as_ref().unwrap();
    assert_eq!(
        (&text.extraction_type, text.id.as_deref()),
        (&ExtractedTextType::Document, Some("doc-1"))
    );

    let report = asset.classification.moderation.raw.as_ref().unwrap();
    let sexual = &report.categories[&ClassificationCategory::Sexual];
    assert_eq!(sexual.status, EvaluationStatus::Evaluated);
    assert_eq!(sexual.likelihood, Some(Likelihood::Likely));
    let qualifiers = sexual.qualifiers.as_ref().unwrap();
    assert_eq!(
        qualifiers[&ModerationQualifier::SexualNudity].likelihood,
        Some(Likelihood::Possible)
    );
    assert_eq!(
        qualifiers[&ModerationQualifier::SexualFictional].reason,
        Some(NotEvaluatedReason::Unavailable)
    );
    assert_eq!(
        report.categories[&ClassificationCategory::Violence].reason,
        Some(NotEvaluatedReason::NotSupported)
    );
    let hash_match = &report.hash_matches[0];
    assert_eq!(
        (
            hash_match.hash_list_id.as_str(),
            hash_match.hash_list_entry_id.as_str(),
            hash_match.distance,
            &hash_match.action
        ),
        ("list-1", "entry-1", 4.0, &HashListAction::Block)
    );
    let links = asset.classification.link_detection.as_ref().unwrap();
    assert_eq!(links.qr_codes.as_ref().unwrap()[0].bounding_box.top, 0.2);
    assert_eq!(links.links.as_ref().unwrap()[0].source, LinkSource::QrCode);
    let provenance = asset
        .classification
        .ai_generated_detection
        .as_ref()
        .unwrap();
    assert_eq!(
        (
            &provenance.provenance,
            &provenance.signals.as_ref().unwrap()[0].kind
        ),
        (&Some(AiProvenance::AiEdited), &AiSignalKind::C2pa)
    );
    let ocr = asset.classification.ocr.as_ref().unwrap();
    assert_eq!(ocr.status, FeatureResultStatus::Evaluated);
    let region = &ocr.text_regions.as_ref().unwrap()[0];
    assert!(region.personal_information);
    assert_eq!(region.bounding_box.left, 0.5);
    assert_eq!(moderation.timeline.as_ref().unwrap().segment_count, 3);
    let page: AssetTimelinePage = serde_json::from_value(json!({"items":[{"source":"frame-text","startSeconds":0,"endSeconds":1,"categories":{"hate":{"status":"partial","likelihood":"unlikely","score":0.1}}}],"nextCursor":null,"hasMore":false})).unwrap();
    let segment = &page.items[0];
    assert_eq!(segment.source, MediaSegmentSource::FrameText);
    assert_eq!(
        segment.categories[&ClassificationCategory::Hate].status,
        EvaluationStatus::Partial
    );
}

#[test]
fn unknown_enum_values_and_keys_still_decode_and_round_trip() {
    let wire = json!({"id":"asset-1","type":"hologram","content":{"status":"archived","removalReason":"expired"},"upload":{"status":"completed"},"classification":{"status":"paused","moderation":{"history":[{"type":"escalated","at":7,"actor":{"type":"assistant","id":null,"name":null},"decision":"deferred","reason":"audit"}],"decision":"escalated","flaggedCategories":[],"regions":[],"raw":{"categories":{"gore":{"status":"skipped","likelihood":"certain","qualifiers":{"bots":{"status":"evaluated"}}}}}}}});
    let wire = complete::<Asset>(wire);
    let asset: Asset = serde_json::from_value(wire.clone()).unwrap();
    assert_eq!(asset.asset_type, AssetType::from("hologram"));
    assert_eq!(
        (
            &asset.classification.status,
            &asset.classification.moderation.decision,
            &asset.classification.moderation.history[0].decision,
            &asset.content.status,
            &asset.content.removal_reason
        ),
        (
            &AssetClassificationStatus::from("paused"),
            &Some(AssetModerationDecision::from("escalated")),
            &Some(AssetModerationDecision::from("deferred")),
            &AssetContentStatus::from("archived"),
            &Some(AssetContentRemovalReason::from("expired"))
        )
    );
    let entry = &asset.classification.moderation.history[0];
    assert_eq!(
        (&entry.entry_type, &entry.actor.actor_type, &entry.reason),
        (
            &AssetHistoryEntryType::from("escalated"),
            &ActorType::from("assistant"),
            &Some(AssetHistoryReason::from("audit"))
        )
    );
    // Only `completed` and `failed` settle an asset, so a classification status this SDK version
    // does not know is still waiting, whatever the moderation status says.
    assert!(!asset.is_decided());
    let gore = &&asset
        .classification
        .moderation
        .raw
        .as_ref()
        .unwrap()
        .categories[&ClassificationCategory::from("gore")];
    assert_eq!(gore.status, EvaluationStatus::from("skipped"));
    assert!(gore
        .qualifiers
        .as_ref()
        .unwrap()
        .contains_key(&ModerationQualifier::from("bots")));
    let reencoded = serde_json::to_value(&asset).unwrap();
    assert_eq!(reencoded["type"], "hologram");
    assert_eq!(
        reencoded["classification"]["moderation"]["decision"],
        "escalated"
    );
    assert_eq!(reencoded["content"]["removalReason"], "expired");
    assert_eq!(
        reencoded["classification"]["moderation"]["history"][0]["actor"]["type"],
        "assistant"
    );
    assert_eq!(
        reencoded["classification"]["moderation"]["raw"]["categories"]["gore"]["likelihood"],
        "certain"
    );
}

#[test]
fn events_decode_typed_type_and_severity() {
    let mut wire = json!({
      "items": [
        {
          "id": "e1",
          "projectId": "p1",
          "createdAt": 1,
          "type": "asset.blocked",
          "severity": "high",
          "title": "t",
          "resource": {
            "kind": "asset",
            "id": "a1",
            "sequence": 4
          },
          "facts": [
            {
              "key": "flagged-categories",
              "value": [
                "sexual"
              ]
            }
          ]
        },
        {
          "id": "e2",
          "projectId": "p1",
          "createdAt": 2,
          "type": "billing.charged",
          "severity": "critical",
          "title": "t",
          "facts": []
        }
      ],
      "nextCursor": "c",
      "hasMore": false
    });
    for item in wire["items"].as_array_mut().unwrap() {
        *item = complete::<Event>(item.take());
    }
    let page: EventsPage = serde_json::from_value(wire).unwrap();
    let blocked = &page.items[0];
    assert_eq!(blocked.event_type, EventType::AssetBlocked);
    assert_eq!(blocked.severity, EventSeverity::High);
    assert_eq!(
        blocked.resource,
        Some(EventResource::new(EventResourceKind::Asset, "a1", 4))
    );
    let future = &page.items[1];
    assert_eq!(future.event_type, EventType::from("billing.charged"));
    assert_eq!(future.severity, EventSeverity::from("critical"));

    let payload = WebhookEventPayload::from_event(blocked);
    assert_eq!(payload.event_type, EventType::AssetBlocked);
    assert_eq!(payload.resource, blocked.resource);
}

#[test]
fn lens_transform_decodes_typed_image_options() {
    let lens: Lens = serde_json::from_value(complete::<Lens>(json!({
        "identifier": "card",
        "type": "image",
        "transform": {
            "format": "webp", "fit": "cover", "flip": "hv", "segment": "foreground",
            "border": { "color": "#000", "width": 2 },
            "gravity": { "mode": "box-center", "x": 0.5 },
            "trim": { "top": 4, "border": { "tolerance": 0.2 } },
            "fps": 12,
            "customUnknownOption": 12
        }
    })))
    .unwrap();
    assert_eq!(lens.lens_type, LensType::Image);
    let options = lens.transform.unwrap();
    assert_eq!(options.format, Some(ImageFormat::Webp));
    assert_eq!(options.fit, Some(ImageFit::Cover));
    assert_eq!(options.flip, Some(ImageFlip::Hv));
    assert_eq!(options.segment, Some(ImageSegment::Foreground));
    assert_eq!(
        options
            .border
            .as_ref()
            .map(|b| (b.color.as_deref(), b.width)),
        Some((Some("#000"), Some(2.0)))
    );
    assert_eq!(
        options.gravity,
        Some(Gravity::Point(
            GravityPoint::new(GravityMode::BoxCenter).x(0.5)
        ))
    );
    let Some(Trim::Edges(edges)) = &options.trim else {
        panic!("expected trim edges, got {:?}", options.trim);
    };
    assert_eq!(edges.top, Some(4.0));
    assert_eq!(
        edges.border,
        Some(TrimBorder::Options(TrimBorderOptions::new().tolerance(0.2)))
    );
    assert_eq!(options.fps, Some(12.0));
    // An option this SDK version does not know is kept as received.
    assert_eq!(options.extra.get("customUnknownOption"), Some(&json!(12)));

    let modes: ImageTransformOptions =
        serde_json::from_value(json!({ "gravity": "face", "trim": "border" })).unwrap();
    assert_eq!(modes.gravity, Some(GravityPosition::Face.into()));
    assert_eq!(modes.trim, Some(TrimMode::Border.into()));
}

#[test]
fn typed_image_transform_serializes_to_wire_options_and_selector() {
    let options = ImageTransformOptions::new()
        .format(ImageFormat::Avif)
        .gravity(GravityPosition::Entropy)
        .trim(TrimEdges::new().left(3.0).border(TrimBorder::Enabled(true)));
    assert_eq!(
        serde_json::to_value(&options).unwrap(),
        json!({ "format": "avif", "gravity": "entropy", "trim": { "left": 3.0, "border": true } })
    );
    assert_eq!(
        CdnTransform::from(options).selector().unwrap(),
        "format=avif,gravity=entropy,trim.border=true,trim.left=3"
    );
    let quality = CdnTransform::from(
        ImageTransformOptions::new()
            .dpr(2.0)
            .anim(false)
            .quality(ImageQualityLevel::High)
            .background("#FFAA00"),
    );
    assert_eq!(
        quality.selector().unwrap(),
        "anim=false,background=ffaa00,dpr=2,quality=high"
    );
    let options: ImageTransformOptions =
        serde_json::from_value(json!({ "quality": 80, "dpr": 1.5 })).unwrap();
    assert_eq!(options.quality, Some(ImageQuality::Value(80)));
    let upper_case: ImageTransformOptions = serde_json::from_value(json!({ "Width": 1 })).unwrap();
    assert_eq!(
        CdnTransform::from(upper_case)
            .selector()
            .unwrap_err()
            .code(),
        &"sdk/invalid-argument"
    );
}

#[test]
fn search_models_use_typed_mode_status_and_fields() {
    let response: AssetSearchResponse = serde_json::from_value(json!({
        "query": "beach",
        "items": [{ "asset": complete::<Asset>(json!({ "id": "a1" })), "score": 1, "matchedFields": ["externalId", "visual", "audio"] }],
        "semanticStatus": "indexing",
        "nextCursor": null,
        "hasMore": false
    }))
    .unwrap();
    assert_eq!(response.semantic_status, SemanticStatus::Indexing);
    assert_eq!(
        response.items[0].matched_fields,
        vec![
            SearchMatchField::ExternalId,
            SearchMatchField::Visual,
            SearchMatchField::from("audio")
        ]
    );
    let request = SearchAssets::new("beach").mode(SearchMode::Semantic);
    assert_eq!(
        serde_json::to_value(request).unwrap(),
        json!({ "query": "beach", "mode": "semantic" })
    );
}

#[test]
fn newer_event_types_decode_to_their_own_variants() {
    let decode = |wire: &str| serde_json::from_value::<EventType>(json!(wire)).unwrap();
    assert_eq!(decode("asset.limited"), EventType::AssetLimited);
    assert_eq!(decode("asset.deleted"), EventType::AssetDeleted);
    assert_eq!(
        decode("asset.content-removed"),
        EventType::AssetContentRemoved
    );
    assert_eq!(decode("asset.retried"), EventType::AssetRetried);
    assert_eq!(
        decode("usage.uploads-paused"),
        EventType::UsageUploadsPaused
    );
    assert_eq!(
        decode("usage.free-uploads-exhausted"),
        EventType::UsageFreeUploadsExhausted
    );
    assert_eq!(
        decode("asset.progress-updated"),
        EventType::AssetProgressUpdated
    );
    assert_eq!(decode("connector.disabled"), EventType::ConnectorDisabled);
    assert_eq!(decode("project.member-left"), EventType::ProjectMemberLeft);
    assert_eq!(decode("api-key.deleted"), EventType::ApiKeyDeleted);
    assert_eq!(
        decode("usage.spend-limit-reached"),
        EventType::from("usage.spend-limit-reached")
    );
    assert_eq!(
        decode("uploader.daily-limit-reached"),
        EventType::UploaderDailyLimitReached
    );
    assert_eq!(
        decode("project.member-removed"),
        EventType::ProjectMemberRemoved
    );
    assert_eq!(
        decode("project.member-role-changed"),
        EventType::ProjectMemberRoleChanged
    );
    assert_eq!(
        decode("project.invitation-sent"),
        EventType::ProjectInvitationSent
    );
    assert_eq!(decode("api-key.created"), EventType::ApiKeyCreated);
    assert_eq!(decode("api-key.revoked").as_str(), "api-key.revoked");
    assert_eq!(
        decode("api-key.rotated"),
        EventType::from("api-key.rotated")
    );
}

#[test]
fn policy_review_decodes_and_encodes() {
    let score: calmlens::models::CategoryPolicyScore = serde_json::from_str(r#"{"score":0.9,"action":"block","review":true,"settings":{"action":"block","allowances":[],"restrictions":[{"when":["spam-promotion"],"action":"block","review":true}],"review":false}}"#).unwrap();
    assert_eq!(score.review, Some(true));
    let settings = score.settings.unwrap();
    assert_eq!(settings.review, Some(false));
    assert_eq!(settings.restrictions[0].review, Some(true));
    let patch = calmlens::models::CategoryPolicySettingsPatch::new().review(true);
    assert_eq!(
        serde_json::to_value(patch).unwrap(),
        serde_json::json!({ "review": true })
    );
}

#[test]
fn report_policy_snapshot_decodes_into_typed_models() {
    let policy: AssetAutomatedModeration = serde_json::from_str(r#"{"categories":{"violence":{"score":0.9,"action":"block","source":{"kind":"allowance","indexes":[0,1]},"settings":{"action":"block","allowances":[],"restrictions":[{"name":"snapshot-rule","when":["violence-graphic","violence-injury"],"unless":["violence-documentary"],"action":"block"}]}}},"explanationComplete":true,"source":"hash-list","flaggedCategories":["violence"],"decision":"purged"}"#).unwrap();
    let category = &policy.categories.as_ref().unwrap()[&ClassificationCategory::Violence];
    let settings = category.settings.as_ref().unwrap();
    assert_eq!(settings.action, "block");
    assert_eq!(
        settings.restrictions[0].name.as_deref(),
        Some("snapshot-rule")
    );
    assert_eq!(
        settings.restrictions[0].unless.as_deref(),
        Some([ModerationQualifier::from("violence-documentary")].as_slice())
    );
    assert_eq!(
        category.source.as_ref().unwrap().indexes.as_deref(),
        Some([0, 1].as_slice())
    );
    let decision = &policy;
    assert_eq!(decision.source, Some(ModerationSource::HashList));
    assert_eq!(decision.decision, AssetModerationDecision::Purged);
    assert_eq!(
        decision.flagged_categories,
        vec![ClassificationCategory::Violence]
    );
}

/// Updating settings replaces them, so sending back those read must keep every one, including
/// clearing what is unset and a setting this SDK version doesn't know.
#[test]
fn settings_read_convert_to_a_definition_holding_every_setting() {
    let read = json!({
        "retainContent": true,
        "blockUnmoderatedAssets": false,
        "trashRetentionDays": 7,
        "storeSensitiveMetadata": true,
        "streamingEnabled": true,
        "streamingMaxResolution": "1440p",
        "autoTaggingEnabled": true,
        "aiMediaSearchEnabled": true,
        "remoteUrlRule": null,
        "humanReview": {
            "allowedSamplePercent": 1.5,
            "restrictedSamplePercent": 2.5,
            "uncertaintyMarginPercent": 3.5,
            "reviewMissingEvidence": true,
        },
        "authorRules": {
            "enabled": true,
            "strikes": 2,
            "windowDays": 14,
            "status": "suspended",
            "durationDays": 3,
        },
        "authorSignals": {
            "velocity": {
                "enabled": true,
                "uploads": 5,
                "windowMinutes": 10,
                "effect": "strike",
                "durationDays": 1,
            },
            "repetition": {
                "enabled": false,
                "copies": 5,
                "windowHours": 24,
                "acrossAuthors": true,
                "effect": "watch",
                "durationDays": 7,
            },
        },
        "origins": ["https://example.com"],
        "defaultFolderId": null,
        "humanCheck": "always",
        "nativeApps": true,
        "allowUploadsFromAnyOrigin":false,
        "discussions": {
            "enabled": true,
            "signIn": { "sso": true, "email": false },
            "premoderation": "all",
            "newAuthorPosts": 5,
            "sort": "top",
            "reactions": false,
            "replyEmails": false,
            "avatarUploads": false,
            "attachments": true,
            "closeAfterDays": 30,
            "branding": false,
        },
        "theme": {
            "colorScheme": "dark",
            "light": { "primary": "#112233", "surface": null },
            "dark": { "primary": null, "surface": "#0f172a" },
            "radius": 12,
            "fontFamily": "Lora",
        },
        "futureSetting": "kept",
    });
    let settings: ProjectSettings = serde_json::from_value(read.clone()).unwrap();
    let definition = ProjectSettingsDefinition::from(settings);
    assert_eq!(serde_json::to_value(definition).unwrap(), read);
}
