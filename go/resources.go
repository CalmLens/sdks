package calmlens

import (
	"context"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// TextService moderates plain text.
type TextService struct{ c *ServerClient }

// AssetsService uploads, moderates, lists and manages assets.
type AssetsService struct{ c *ServerClient }

// FoldersService manages folders.
type FoldersService struct{ c *ServerClient }

// EventsService reads the project event feed.
type EventsService struct{ c *ServerClient }

// Search finds assets by keyword, semantic or hybrid search.
func (s *AssetsService) Search(ctx context.Context, options SearchAssetsOptions) (*AssetSearchResponse, error) {
	ctx, paramsErr := withCall(ctx, "assets.search", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result AssetSearchResponse
	if err = s.c.request(ctx, "GET", s.c.project("assets/search"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// List returns one page of assets. Use ListAll to iterate over every page.
func (s *AssetsService) List(ctx context.Context, options ListAssetsOptions) (*AssetPage, error) {
	ctx, paramsErr := withCall(ctx, "assets.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result AssetPage
	if err = s.c.request(ctx, "GET", s.c.project("assets"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns the current state of an asset. With WaitFor AssetWaitForDecision the API
// holds the response until the asset is settled or WaitTimeout passes; give the call a
// Params.Timeout longer than WaitTimeout if Options.Timeout is shorter.
func (s *AssetsService) Retrieve(ctx context.Context, options RetrieveAssetOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("assets", options.AssetID, "")
	if err != nil {
		return nil, err
	}
	if options.WaitTimeout < 0 || options.WaitTimeout > MaxAssetWaitTimeout*time.Second || options.WaitTimeout%time.Second != 0 {
		return nil, invalid(CodeSDKInvalidArgument, "WaitTimeout must be whole seconds from 1s to 30s, or zero for the default")
	}
	params := url.Values{}
	if options.WaitFor != "" {
		params.Set("waitFor", string(options.WaitFor))
	}
	if options.WaitTimeout > 0 {
		params.Set("waitTimeout", strconv.Itoa(int(options.WaitTimeout/time.Second)))
	}
	if options.IncludeTrashed {
		params.Set("includeTrashed", "true")
	}

	var result Asset
	if err = s.c.request(ctx, "GET", path, params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// RetrieveByExternalID returns the project's asset that has options.ExternalID, such as the one an
// asset/duplicate-external-id error names. It returns asset/not-found when no asset has it.
func (s *AssetsService) RetrieveByExternalID(ctx context.Context, options RetrieveAssetByExternalIDOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.retrieveByExternalId", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	externalID, err := segment(options.ExternalID)
	if err != nil {
		return nil, err
	}
	var result Asset
	if err = s.c.request(ctx, "GET", s.c.project("assets/by-external-id/"+externalID), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Update patches an asset; see UpdateAssetOptions.
func (s *AssetsService) Update(ctx context.Context, options UpdateAssetOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.assetRequest(ctx, "PATCH", options.AssetID, "", options)
}

// ClassifyFeatures adds missing person and face detections to a retained image.
func (s *AssetsService) ClassifyFeatures(ctx context.Context, options ClassifyFeaturesOptions) (*Asset, error) {
	ctx, err := withCall(ctx, "assets.classifyFeatures", options.Params)
	if err != nil {
		return nil, err
	}
	return s.assetRequest(ctx, "POST", options.AssetID, "/classify-features", map[string]any{"features": options.Features})
}

// Retry processes an asset that failed to process (Processing.Status ClassificationStatusFailed)
// again: processing returns to ClassificationStatusProcessing and moderation to
// ModerationStatusPending.
func (s *AssetsService) Retry(ctx context.Context, options AssetIDOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.retry", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.assetRequest(ctx, "POST", options.AssetID, "/retry", nil)
}

// CompleteBundle completes an open bundle: it takes no more sub-assets, and CalmLens moderates its
// sub-assets together and gives the bundle one decision. It returns the bundle, still pending: wait for
// its decision with WaitForDecision or its decision event. It fails with CodeBundleEmpty while the
// bundle has no sub-assets, and CodeBundleClosed once it is completed or expired.
func (s *AssetsService) CompleteBundle(ctx context.Context, options AssetIDOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.completeBundle", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.completeBundle(ctx, options.AssetID, "")
}

// completeBundle sends POST /assets/:id/complete, with key as its Idempotency-Key when set.
func (s *AssetsService) completeBundle(ctx context.Context, assetID, key string) (*Asset, error) {
	path, err := resourcePath("assets", assetID, "/complete")
	if err != nil {
		return nil, err
	}
	var result Asset
	if err = s.c.send(ctx, call{method: "POST", path: path, idempotencyKey: key}, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// CreateBundle creates a bundle, uploads options.SubAssets in order and
// completes it, so CalmLens moderates the sub-assets together and gives the bundle one decision. It
// returns the completed bundle, still pending; its sub-assets are its children (ListChildren). A
// failed step returns its error at once, leaving the bundle open until it expires an hour after
// it was created. With Params.IdempotencyKey set, each step sends a key derived from it
// ("<key>:bundle", "<key>:part-<n>" from 1, and "<key>:complete"), so the whole call can be
// repeated safely; without one, each upload generates its own.
func (s *AssetsService) CreateBundle(ctx context.Context, options CreateBundleOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.createBundle", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	if len(options.SubAssets) == 0 {
		return nil, invalid(CodeSDKInvalidArgument, "SubAssets must list at least one sub-asset")
	}
	key := options.IdempotencyKey
	step := func(suffix string) string {
		if key == "" {
			return ""
		}
		return key + ":" + suffix
	}
	bundle, err := s.submit(asOperation(ctx, "assets.create"), SubmitAssetOptions{
		Type: AssetTypeBundle, Name: options.Name, ProcessingOptions: options.ProcessingOptions,
		Visibility: options.Visibility, Metadata: options.Metadata, Tags: options.Tags,
		AltText: options.AltText, AuthorID: options.AuthorID, Context: options.Context,
		ExternalID: options.ExternalID, ExternalURL: options.ExternalURL, FolderID: options.FolderID,
		Folder: options.Folder, UploaderID: options.UploaderID, PolicyID: options.PolicyID, Params: Params{IdempotencyKey: step("bundle")},
	}, false)
	if err != nil {
		return nil, err
	}
	for index, subAsset := range options.SubAssets {
		_, err := s.submit(asOperation(ctx, "assets.create"), SubmitAssetOptions{
			Name: subAsset.Name, Content: subAsset.Content, URL: subAsset.URL, ParentID: &bundle.ID,
			ProcessingOptions: subAsset.ProcessingOptions, Metadata: subAsset.Metadata, Tags: subAsset.Tags,
			AltText: subAsset.AltText, AuthorID: subAsset.AuthorID, Context: subAsset.Context, ExternalURL: subAsset.ExternalURL,
			Params: Params{IdempotencyKey: step("part-" + strconv.Itoa(index+1))},
		}, false)
		if err != nil {
			return nil, err
		}
	}
	return s.completeBundle(asOperation(ctx, "assets.completeBundle"), bundle.ID, step("complete"))
}

// Decide records a reviewer's decision, replacing the policy's: the asset's moderation status
// becomes options.Decision, the note joins its review history and the matching asset.<status>
// event is sent with the API key as its Actor. An asset still pending moderation can only be
// blocked or purged. Purging needs ConfirmPurge and the assets:delete permission, and
// permanently deletes the stored content.
func (s *AssetsService) Decide(ctx context.Context, options DecideAssetOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.decide", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.assetRequest(ctx, "POST", options.AssetID, "/decisions", options)
}

// RequestReview sends an asset to the project's human review queue, such as when one of your
// app's users reports it, with an optional Note reviewers see. It doesn't change how the asset is
// delivered: a reviewer's decision does. It returns the review: a new one (LastResponse.StatusCode
// 201, Reason PendingReviewReasonReported, sending asset.review-requested; for an asset without a
// decision yet, including one whose processing failed, the review joins the queue once a decision
// lands), or the one already waiting for the asset (200), unchanged. It returns asset/not-reviewable (Details["reason"] "child-asset" or
// "content-unavailable") and asset/held. It is retried only
// with Params.IdempotencyKey, which makes repeating it safe.
func (s *AssetsService) RequestReview(ctx context.Context, options RequestAssetReviewOptions) (*AssetReviewRequest, error) {
	ctx, paramsErr := withCall(ctx, "assets.requestReview", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("assets", options.AssetID, "/review-requests")
	if err != nil {
		return nil, err
	}
	var result AssetReviewRequest
	if err = s.c.request(ctx, "POST", path, nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// DefaultDecisionTimeout is how long WaitForDecision waits when no Timeout is given.
const DefaultDecisionTimeout = 60 * time.Second

// WaitForDecision's checks: an answer that wasn't held for its whole wait is followed by a pause
// starting at decisionPollFirstDelay and growing by decisionPollFactor up to decisionPollMaxDelay.
// Each held request is allowed its wait plus decisionWaitMargin whatever Options.Timeout says.
const (
	decisionPollFirstDelay = 500 * time.Millisecond
	decisionPollFactor     = 1.5
	decisionPollMaxDelay   = 2 * time.Second
	decisionWaitMargin     = 10 * time.Second
)

// WaitForDecision retrieves an asset until it is settled, its Classification.Status
// ClassificationStatusCompleted (with its decision in Classification.Moderation.Decision) or
// ClassificationStatusFailed, and returns that asset. A ClassificationStatusQueued or
// ClassificationStatusProcessing asset is still waiting, even when a reviewer has already decided
// it. Each request asks the API to hold its response until the decision (Retrieve with WaitFor
// AssetWaitForDecision) for up to 30 seconds or the whole seconds left, and is allowed that long
// plus 10 seconds whatever Options.Timeout says; with under a second left it checks without
// waiting. A request held for its whole wait is followed at once, and an earlier still-pending
// answer after a pause of 0.5 seconds, growing 1.5 times each time up to 2 seconds. A zero
// Timeout checks once without waiting. When Timeout (default DefaultDecisionTimeout) passes
// before it is settled it returns a *Error with code sdk/timeout and Details {"assetId",
// "classificationStatus", "moderationDecision"} holding the last statuses seen. The call's
// Params.Deadline or ctx's deadline end the wait the same way. Cancelling ctx stops waiting with
// sdk/cancelled. Webhooks report decisions without holding a request open.
func (s *AssetsService) WaitForDecision(ctx context.Context, options WaitForDecisionOptions) (*Asset, error) {
	return s.waitForAsset(ctx, options, "")
}

// DeliveryResource selects the prepared representation to wait for.
type DeliveryResource string

const (
	DeliveryRendered DeliveryResource = "rendered"
	DeliveryPreview  DeliveryResource = "preview"
	DeliveryHLS      DeliveryResource = "hls"
)

// WaitForDelivery waits for resource preparation using the same time budget as WaitForDecision.
func (s *AssetsService) WaitForDelivery(ctx context.Context, options WaitForDecisionOptions, resource DeliveryResource) (*Asset, error) {
	if resource != DeliveryRendered && resource != DeliveryPreview && resource != DeliveryHLS {
		return nil, invalid(CodeSDKInvalidArgument, "Choose rendered, preview or hls")
	}
	return s.waitForAsset(ctx, options, resource)
}

// CreateVersion queues a replacement without changing the caller's options.
func (s *AssetsService) CreateVersion(ctx context.Context, options SubmitAssetOptions) (*Asset, error) {
	if options.ExternalID == nil || *options.ExternalID == "" {
		return nil, invalid(CodeSDKInvalidArgument, "An external ID is required")
	}
	options.Overwrite = true
	return s.Create(ctx, options)
}

// Decision is the current decision, or nil before one is made.
func (a *Asset) Decision() *ModerationDecision { return a.Classification.Moderation.Decision }

// IsProcessing reports whether classification is queued or running.
func (a *Asset) IsProcessing() bool {
	return a.Classification.Status == ClassificationStatusQueued || a.Classification.Status == ClassificationStatusProcessing
}

func (s *AssetsService) waitForAsset(ctx context.Context, options WaitForDecisionOptions, resource DeliveryResource) (*Asset, error) {
	operation := "assets.waitForDecision"
	if resource != "" {
		operation = "assets.waitForDelivery"
	}
	ctx, paramsErr := withCall(ctx, operation, options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	timeout := DefaultDecisionTimeout
	if options.Timeout != nil {
		timeout = *options.Timeout
	}
	if timeout < 0 {
		return nil, invalid(CodeSDKInvalidArgument, "Timeout cannot be negative")
	}
	deadline := s.c.now().Add(timeout)
	// The requests end with the wait, too.
	pollCtx := ctx
	if timeout > 0 {
		var cancel context.CancelFunc
		pollCtx, cancel = context.WithTimeout(ctx, timeout)
		defer cancel()
	}
	var last *Asset
	timedOut := func() (*Asset, error) {
		details := JSON{"assetId": options.AssetID, "classificationStatus": nil, "moderationDecision": nil}
		if last != nil {
			details["classificationStatus"] = string(last.Classification.Status)
			if decision := last.Classification.Moderation.Decision; decision != nil {
				details["moderationDecision"] = string(*decision)
			}
		}
		return nil, &Error{Code: CodeSDKTimeout, Message: "Asset " + options.AssetID + " did not settle within " + timeout.String(), Details: details}
	}
	delay := decisionPollFirstDelay
	for {
		if err := ctx.Err(); err != nil {
			return nil, transportError(err)
		}
		left := deadline.Sub(s.c.now())
		if call, bounded := s.c.remaining(ctx); bounded && call < left {
			left = call
		}
		// The API waits whole seconds; with less than one left, the check doesn't wait. Time left
		// is counted in whole milliseconds, as the deadline is set.
		wait := 0
		if left = left.Round(time.Millisecond); left >= time.Second {
			wait = min(MaxAssetWaitTimeout, int(left/time.Second))
		}
		params := options.Params
		params.Deadline = 0
		retrieve := RetrieveAssetOptions{AssetID: options.AssetID, Params: params}
		if wait >= 1 {
			retrieve.WaitFor, retrieve.WaitTimeout = AssetWaitForDecision, time.Duration(wait)*time.Second
			retrieve.Params.Timeout = max(s.c.timeout(ctx), time.Duration(wait)*time.Second+decisionWaitMargin)
		}
		checked := s.c.now()
		asset, err := s.Retrieve(pollCtx, retrieve)
		if ctx.Err() != nil {
			return nil, transportError(ctx.Err())
		}
		if err != nil {
			if pollCtx.Err() != nil || CodeOf(err) == CodeSDKTimeout && !s.c.now().Before(deadline) {
				return timedOut()
			}
			return nil, err
		}
		last = asset
		if resource != "" {
			c, d := asset.Content, asset.Decision()
			if asset.Classification.Status == ClassificationStatusFailed || c.Status == "removed" || (d != nil && (*d == "blocked" || *d == "purged")) || (resource == DeliveryHLS && c.HLS != nil && c.HLS.Status == "unavailable") {
				return nil, &Error{Code: CodeAssetContentUnavailable, Message: "Requested asset resource is unavailable"}
			}
			if resource == DeliveryRendered && c.Rendered != nil || resource == DeliveryPreview && c.Preview != nil || resource == DeliveryHLS && c.HLS != nil && c.HLS.Status == "ready" {
				return asset, nil
			}
		} else if asset.Classification.Status == ClassificationStatusCompleted || asset.Classification.Status == ClassificationStatusFailed {
			return asset, nil
		}
		held := wait >= 1 && s.c.now().Sub(checked) >= time.Duration(wait)*time.Second
		remaining := deadline.Sub(s.c.now())
		pause := min(delay, remaining)
		if held {
			pause = 0
		}
		// The next check must start before the call's deadline, too.
		if remaining <= 0 || !s.c.inTime(ctx, pause) {
			return timedOut()
		}
		if held {
			continue
		}
		if err = s.c.sleep(ctx, pause); err != nil {
			return nil, transportError(err)
		}
		delay = min(decisionPollMaxDelay, time.Duration(float64(delay)*decisionPollFactor))
	}
}

// RemoveContent removes the asset's stored content (source, preview and retained extracted
// text) and keeps the record, metadata and classification results. The returned asset has
// Content.Status ContentStatusRemoved with RemovalReason ContentRemovalReasonRequested, and the
// CDN no longer serves its content.
func (s *AssetsService) RemoveContent(ctx context.Context, options AssetIDOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.removeContent", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.assetRequest(ctx, "DELETE", options.AssetID, "/content", nil)
}

// DeleteAssetResult is what Assets.Delete did with an asset.
type DeleteAssetResult struct {
	responseJSON
	// Asset is the asset in the trash, with its TrashedAt set, or nil once it is deleted for good.
	Asset *Asset `json:"asset"`
	APIResource
}

// Delete deletes the asset with its child assets. It goes into the project's trash for
// trashRetentionDays (30 by default), where it is neither delivered nor listed but can be
// restored with Restore, and is then deleted for good; the result holds the trashed asset.
// An asset in the trash acts as deleted, so deleting it again fails with CodeAssetNotFound and
// changes nothing. Permanent deletes the asset for good at once, from the trash or not, and needs
// the assets:trash permission too; in a project whose trashRetentionDays is 0 every deletion is
// for good. Once the asset is deleted for good the result's Asset is nil. An asset extracted from
// another (one with a ParentID) fails with CodeAssetChildNotDeletable: delete its parent instead.
func (s *AssetsService) Delete(ctx context.Context, options DeleteAssetOptions) (*DeleteAssetResult, error) {
	ctx, paramsErr := withCall(ctx, "assets.delete", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("assets", options.AssetID, "")
	if err != nil {
		return nil, err
	}
	params := url.Values{}
	if options.Permanent {
		params.Set("permanent", "true")
	}
	var result DeleteAssetResult
	if err = s.c.request(ctx, "DELETE", path, params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Restore brings an asset back from the project's trash, with its child assets: it is
// delivered and listed again. It fails with CodeAssetNotTrashed for an asset that isn't in the
// trash.
func (s *AssetsService) Restore(ctx context.Context, options AssetIDOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.restore", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.assetRequest(ctx, "POST", options.AssetID, "/restore", nil)
}

// Rollback makes an earlier version of an asset current again: it takes back the ExternalID, and
// the versions uploaded after it leave the chain as standalone assets. The current version is
// returned as it is. It fails with CodeAssetVersionNotRestorable (its details' reason says why)
// for an asset that was never a version, had its content removed or isn't approved for everyone,
// and with CodeAssetNotFound for one in the trash.
func (s *AssetsService) Rollback(ctx context.Context, options AssetIDOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.rollback", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.assetRequest(ctx, "POST", options.AssetID, "/rollback", nil)
}

// Batch runs one operation on up to 500 assets in one request: delete (into the trash, or for
// good), delete permanently, restore, remove content, add or remove Tags, move into FolderID, set
// Visibility, set Metadata or ask for automatic tagging. Every asset must exist in the project,
// and only restoring and deleting permanently find assets in the trash (a plain delete naming one
// fails with CodeAssetNotFound); the key needs, for each asset's folder, assets:delete to delete or
// remove content, assets:trash to restore, both to delete permanently, or assets:update to tag,
// move, change visibility, edit metadata or auto-tag; and a deletion or restore can't name an
// asset extracted from another (CodeAssetChildNotDeletable), or nothing is queued. It returns once
// the operation is queued, with the batch's BatchID; the work runs in the background and records
// asset.trashed, asset.deleted, asset.restored or asset.content-removed for each asset it deletes,
// restores or empties, with a FactBatchID fact naming BatchID. Assets under a safety hold are
// skipped. It is retried only with Params.IdempotencyKey, which makes repeating it safe.
func (s *AssetsService) Batch(ctx context.Context, options BatchAssetsOptions) (*BatchAssetsResponse, error) {
	ctx, paramsErr := withCall(ctx, "assets.batch", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result BatchAssetsResponse
	body := JSON{"assetIds": options.AssetIDs, "operation": options.Operation}
	if options.Tags != nil {
		body["tags"] = options.Tags
	}
	options.FolderID.put(body, "folderId")
	if options.Visibility != "" {
		body["visibility"] = options.Visibility
	}
	if options.Metadata != nil {
		body["metadata"] = options.Metadata
	}
	if err := s.c.request(ctx, "POST", s.c.project("assets/batch"), nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Move moves an asset into a folder, by its ID or its path (Folder, with CreateIfMissing to make
// it), or to the root when both are nil.
func (s *AssetsService) Move(ctx context.Context, options MoveAssetOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "assets.move", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	body := JSON{"folderId": options.FolderID}
	if options.Folder != nil {
		body = JSON{"folder": options.Folder}
	}
	return s.assetRequest(ctx, "POST", options.AssetID, "/move", body)
}

func (s *AssetsService) assetRequest(ctx context.Context, method, id, suffix string, body any) (*Asset, error) {
	path, err := resourcePath("assets", id, suffix)
	if err != nil {
		return nil, err
	}
	var result Asset
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListChildren returns one page of an asset's children. Use ListChildrenAll to iterate
// over every page.
func (s *AssetsService) ListChildren(ctx context.Context, options ListAssetChildrenOptions) (*AssetPage, error) {
	ctx, paramsErr := withCall(ctx, "assets.listChildren", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("assets", options.AssetID, "/children")
	if err != nil {
		return nil, err
	}
	params, err := query(ListAssetsOptions{Cursor: options.Cursor, PageSize: options.PageSize, Sort: options.Sort})
	if err != nil {
		return nil, err
	}
	var result AssetPage
	if err = s.c.request(ctx, "GET", path, params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListVersions returns one page of the versions of an asset uploaded with the same external ID
// and Overwrite, newest first: the current version, then each earlier one it replaced. AssetID
// may name any version of the chain. Use ListVersionsAll to iterate over every page.
func (s *AssetsService) ListVersions(ctx context.Context, options ListAssetVersionsOptions) (*AssetPage, error) {
	ctx, paramsErr := withCall(ctx, "assets.listVersions", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("assets", options.AssetID, "/versions")
	if err != nil {
		return nil, err
	}
	params, err := query(ListAssetsOptions{Cursor: options.Cursor, PageSize: options.PageSize})
	if err != nil {
		return nil, err
	}
	var result AssetPage
	if err = s.c.request(ctx, "GET", path, params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// FindSimilar returns the project's assets most like the given one, closest first: by what the
// content shows or says (SimilarAssetsModeSimilar, the default), or images that are the same
// picture (SimilarAssetsModeDuplicates). Status says whether the comparison could run.
func (s *AssetsService) FindSimilar(ctx context.Context, options FindSimilarAssetsOptions) (*SimilarAssets, error) {
	ctx, paramsErr := withCall(ctx, "assets.findSimilar", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("assets", options.AssetID, "/similar")
	if err != nil {
		return nil, err
	}
	params, err := query(struct {
		Mode     SimilarAssetsMode `json:"mode,omitempty"`
		PageSize int               `json:"pageSize,omitempty"`
	}{options.Mode, options.PageSize})
	if err != nil {
		return nil, err
	}
	var result SimilarAssets
	if err = s.c.request(ctx, "GET", path, params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// ListTimeline returns one page of an audio or video asset's findings timeline, in time order,
// from the client's project. Classification.Moderation.Timeline.SegmentCount says how many
// segments there are. Pass each page's NextCursor back unchanged; cursors are opaque. Use
// ListTimelineAll to iterate over every page.
func (s *AssetsService) ListTimeline(ctx context.Context, options ListAssetTimelineOptions) (*AssetTimelinePage, error) {
	ctx, paramsErr := withCall(ctx, "assets.listTimeline", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("assets", options.AssetID, "/timeline")
	if err != nil {
		return nil, err
	}
	params, err := query(struct {
		Cursor   string `json:"cursor,omitempty"`
		PageSize int    `json:"pageSize,omitempty"`
	}{options.Cursor, options.PageSize})
	if err != nil {
		return nil, err
	}
	var result AssetTimelinePage
	if err = s.c.request(ctx, "GET", path, params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// List returns one page of child folders, sorted by name unless options.Sort says otherwise.
// Pass the page's NextCursor as Cursor for the next page, or use ListAll to iterate over every
// page.
func (s *FoldersService) List(ctx context.Context, options ListFoldersOptions) (*FolderPage, error) {
	ctx, paramsErr := withCall(ctx, "folders.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result FolderPage
	if err := s.c.request(ctx, "GET", s.c.project("folders"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a folder.
func (s *FoldersService) Retrieve(ctx context.Context, options FolderIDOptions) (*Folder, error) {
	ctx, paramsErr := withCall(ctx, "folders.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.folderRequest(ctx, "GET", options.FolderID, "", nil)
}

// Create creates a folder.
func (s *FoldersService) Create(ctx context.Context, options CreateFolderOptions) (*Folder, error) {
	ctx, paramsErr := withCall(ctx, "folders.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result Folder
	if err := s.c.request(ctx, "POST", s.c.project("folders"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Update renames a folder.
func (s *FoldersService) Update(ctx context.Context, options UpdateFolderOptions) (*Folder, error) {
	ctx, paramsErr := withCall(ctx, "folders.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.folderRequest(ctx, "PATCH", options.FolderID, "", options)
}

// Move moves a folder under ParentID, or to the root when ParentID is nil.
func (s *FoldersService) Move(ctx context.Context, options MoveFolderOptions) (*Folder, error) {
	ctx, paramsErr := withCall(ctx, "folders.move", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.folderRequest(ctx, "POST", options.FolderID, "/move", JSON{"parentId": options.ParentID})
}

// Delete deletes an empty folder.
func (s *FoldersService) Delete(ctx context.Context, options FolderIDOptions) error {
	ctx, paramsErr := withCall(ctx, "folders.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("folders", options.FolderID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}

func (s *FoldersService) folderRequest(ctx context.Context, method, id, suffix string, body any) (*Folder, error) {
	path, err := resourcePath("folders", id, suffix)
	if err != nil {
		return nil, err
	}
	var result Folder
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// RetrieveAsset returns the asset event is about as it is now, retrieving it by Resource.ID as
// Assets.Retrieve does, such as for an event from List or a verified webhook delivery: events
// carry only the asset's ID. It returns nil and sends nothing for an event whose Resource isn't
// an asset (EventResourceKindAsset), and a *Error with code asset/not-found once the asset is
// deleted. The asset's Sequence orders it against events: an event with a higher
// Resource.Sequence happened after this state, and one with an equal or lower sequence is
// already reflected in it.
func (s *EventsService) RetrieveAsset(ctx context.Context, event *Event) (*Asset, error) {
	if event == nil || event.Resource == nil || event.Resource.Kind != EventResourceKindAsset {
		return nil, nil
	}
	return s.c.Assets.Retrieve(ctx, RetrieveAssetOptions{AssetID: event.Resource.ID})
}

// List returns one page of the event feed. Use ListAll to follow the cursor.
func (s *EventsService) List(ctx context.Context, options ListEventsOptions) (*EventsPage, error) {
	ctx, paramsErr := withCall(ctx, "events.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	// The API takes the types as one comma-separated value.
	params.Del("types")
	if len(options.Types) > 0 {
		types := make([]string, len(options.Types))
		for i, eventType := range options.Types {
			types[i] = string(eventType)
		}
		params.Set("types", strings.Join(types, ","))
	}
	var result EventsPage
	if err = s.c.request(ctx, "GET", s.c.project("events"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Classify moderates plain text and waits for the decision.
func (s *TextService) Classify(ctx context.Context, options ClassifyTextOptions) (*Asset, error) {
	ctx, paramsErr := withCall(ctx, "text.classify", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	if options.Name == "" {
		options.Name = "text"
		if options.ExternalID != nil && *options.ExternalID != "" {
			options.Name = *options.ExternalID
		}
	}
	// Assets.Classify's upload, sent under this call's text.classify operation.
	return s.c.Assets.submit(ctx, SubmitAssetOptions{Name: options.Name, Content: &Content{Type: "text/plain", PlainText: &options.Text}, Visibility: options.Visibility, ProcessingOptions: options.ProcessingOptions, Metadata: options.Metadata, Tags: options.Tags, AltText: options.AltText, AuthorID: options.AuthorID, Context: options.Context, ExternalID: options.ExternalID, Overwrite: options.Overwrite, ReturnExisting: options.ReturnExisting, ParentID: options.ParentID, ExternalURL: options.ExternalURL, FolderID: options.FolderID, Folder: options.Folder, UploaderID: options.UploaderID, PolicyID: options.PolicyID, Params: options.Params}, true)
}

// AuthorsService manages the project's authors: its record of each authorId its uploads name,
// with when CalmLens first and last saw them, their strikes (uploads whose current decision
// blocks or purges them) and a status. Refuse new content from suspended and banned authors in
// your app; a watched author's uploads are held for review. An author who signed in to hosted
// Discussions has a Profile: their display name, picture and reply-email setting.
type AuthorsService struct{ c *ServerClient }

// List returns one page of the project's authors, most recently seen first unless options.Sort
// says otherwise.
func (s *AuthorsService) List(ctx context.Context, options ListAuthorsOptions) (*AuthorPage, error) {
	ctx, paramsErr := withCall(ctx, "authors.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result AuthorPage
	if err := s.c.request(ctx, "GET", s.c.project("authors"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns an author by the authorId your uploads or sign-in tokens name, or by the
// generated athr_ ID for email sign-ins, with their profile if any.
func (s *AuthorsService) Retrieve(ctx context.Context, options AuthorIDOptions) (*Author, error) {
	ctx, paramsErr := withCall(ctx, "authors.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.authorRequest(ctx, "GET", options.AuthorID, nil)
}

// Update watches, suspends, bans or reinstates an author. Their later uploads follow the new
// status; uploads already decided don't change. It records an author.status-changed event.
func (s *AuthorsService) Update(ctx context.Context, options UpdateAuthorOptions) (*Author, error) {
	ctx, paramsErr := withCall(ctx, "authors.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.authorRequest(ctx, "PATCH", options.AuthorID, options)
}

// Delete deletes an author's record and strikes. Their assets stay; a later upload naming the
// author starts a new record. If the author signed in to Discussions, their profile, picture and
// likes are deleted, and their posts become deleted placeholders, so replies keep their place.
func (s *AuthorsService) Delete(ctx context.Context, options AuthorIDOptions) error {
	ctx, paramsErr := withCall(ctx, "authors.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	authorID, err := segment(options.AuthorID)
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", s.c.project("authors/"+authorID), nil, nil, nil)
}

// ListSignals lists the bot and spam signals CalmLens recorded on the author, newest first:
// posting faster than a person could, or the same content again and again, with what each did.
// Signals never change an upload's decision.
func (s *AuthorsService) ListSignals(ctx context.Context, options ListAuthorSignalsOptions) (*AuthorSignalList, error) {
	ctx, paramsErr := withCall(ctx, "authors.listSignals", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	authorID, err := segment(options.AuthorID)
	if err != nil {
		return nil, err
	}
	params, err := query(struct {
		PageSize int `json:"pageSize,omitempty"`
	}{options.PageSize})
	if err != nil {
		return nil, err
	}
	var result AuthorSignalList
	if err = s.c.request(ctx, "GET", s.c.project("authors/"+authorID+"/signals"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Export returns everything CalmLens holds about the author: their record and profile, and their
// posts and likes, such as for a data access request.
func (s *AuthorsService) Export(ctx context.Context, options AuthorIDOptions) (*AuthorExport, error) {
	ctx, paramsErr := withCall(ctx, "authors.export", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	authorID, err := segment(options.AuthorID)
	if err != nil {
		return nil, err
	}
	var result AuthorExport
	if err = s.c.request(ctx, "GET", s.c.project("authors/"+authorID+"/export"), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// DeleteAvatar removes an author's profile picture, so readers see their initial, and returns
// the author. A picture from your author token comes back only when the token brings a new
// AvatarURL.
func (s *AuthorsService) DeleteAvatar(ctx context.Context, options AuthorIDOptions) (*Author, error) {
	ctx, paramsErr := withCall(ctx, "authors.deleteAvatar", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	authorID, err := segment(options.AuthorID)
	if err != nil {
		return nil, err
	}
	var result Author
	if err = s.c.request(ctx, "DELETE", s.c.project("authors/"+authorID+"/avatar"), nil, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// UpdateProfile turns an author's reply emails on or off, such as from your project's own
// notification settings, and returns the author. Turn them on only with their consent. Only
// authors with a Discussions profile have one; another author is author/not-found. It records an
// author.profile-changed event when the setting changes.
func (s *AuthorsService) UpdateProfile(ctx context.Context, options UpdateAuthorProfileOptions) (*Author, error) {
	ctx, paramsErr := withCall(ctx, "authors.updateProfile", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	authorID, err := segment(options.AuthorID)
	if err != nil {
		return nil, err
	}
	var result Author
	if err = s.c.request(ctx, "PATCH", s.c.project("authors/"+authorID+"/profile"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// EndSessions signs an author out of hosted Discussions everywhere, such as when they sign out of
// your project or their account is suspended: every discussion session they hold ends at once, and
// they can sign in again. An author with no profile has no sessions, so nothing changes.
func (s *AuthorsService) EndSessions(ctx context.Context, options AuthorIDOptions) error {
	ctx, paramsErr := withCall(ctx, "authors.endSessions", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	authorID, err := segment(options.AuthorID)
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", s.c.project("authors/"+authorID+"/sessions"), nil, nil, nil)
}

func (s *AuthorsService) authorRequest(ctx context.Context, method, id string, body any) (*Author, error) {
	authorID, err := segment(id)
	if err != nil {
		return nil, err
	}
	var result Author
	if err = s.c.request(ctx, method, s.c.project("authors/"+authorID), nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// HashListsService manages hash lists: perceptual hashes of images the project never wants
// again. Image uploads are compared with every list: flag lists record matches, block lists
// also block close ones.
type HashListsService struct{ c *ServerClient }

// List returns one page of the project's hash lists, newest first unless options.Sort says
// otherwise. Use ListAll to iterate over every page.
func (s *HashListsService) List(ctx context.Context, options ListHashListsOptions) (*HashListPage, error) {
	ctx, paramsErr := withCall(ctx, "hashLists.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result HashListPage
	if err := s.c.request(ctx, "GET", s.c.project("hash-lists"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a hash list.
func (s *HashListsService) Retrieve(ctx context.Context, options HashListIDOptions) (*HashList, error) {
	ctx, paramsErr := withCall(ctx, "hashLists.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.listRequest(ctx, "GET", options.HashListID, nil)
}

// Create creates a hash list.
func (s *HashListsService) Create(ctx context.Context, options CreateHashListOptions) (*HashList, error) {
	ctx, paramsErr := withCall(ctx, "hashLists.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result HashList
	if err := s.c.request(ctx, "POST", s.c.project("hash-lists"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Update renames a hash list or changes its action; the new action applies to later uploads.
func (s *HashListsService) Update(ctx context.Context, options UpdateHashListOptions) (*HashList, error) {
	ctx, paramsErr := withCall(ctx, "hashLists.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.listRequest(ctx, "PATCH", options.HashListID, options)
}

// Delete deletes a hash list and every entry in it.
func (s *HashListsService) Delete(ctx context.Context, options HashListIDOptions) error {
	ctx, paramsErr := withCall(ctx, "hashLists.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("hash-lists", options.HashListID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}

// ListEntries returns one page of a hash list's entries, newest first unless options.Sort says
// otherwise. Use ListEntriesAll to iterate over every page.
func (s *HashListsService) ListEntries(ctx context.Context, options ListHashListEntriesOptions) (*HashListEntryPage, error) {
	ctx, paramsErr := withCall(ctx, "hashLists.listEntries", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("hash-lists", options.HashListID, "/entries")
	if err != nil {
		return nil, err
	}
	params, err := query(ListHashListsOptions{Cursor: options.Cursor, PageSize: options.PageSize, Sort: options.Sort})
	if err != nil {
		return nil, err
	}
	var result HashListEntryPage
	if err = s.c.request(ctx, "GET", path, params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// AddEntry adds a hash, or an image asset's hash, to a hash list. A hash already in the list
// returns its existing entry.
func (s *HashListsService) AddEntry(ctx context.Context, options AddHashListEntryOptions) (*HashListEntry, error) {
	ctx, paramsErr := withCall(ctx, "hashLists.addEntry", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	path, err := resourcePath("hash-lists", options.HashListID, "/entries")
	if err != nil {
		return nil, err
	}
	var result HashListEntry
	if err = s.c.request(ctx, "POST", path, nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// RemoveEntry removes an entry from its hash list.
func (s *HashListsService) RemoveEntry(ctx context.Context, options HashListEntryIDOptions) error {
	ctx, paramsErr := withCall(ctx, "hashLists.removeEntry", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	entryID, err := segment(options.EntryID)
	if err != nil {
		return err
	}
	path, err := resourcePath("hash-lists", options.HashListID, "/entries/"+entryID)
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}

func (s *HashListsService) listRequest(ctx context.Context, method, id string, body any) (*HashList, error) {
	path, err := resourcePath("hash-lists", id, "")
	if err != nil {
		return nil, err
	}
	var result HashList
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
