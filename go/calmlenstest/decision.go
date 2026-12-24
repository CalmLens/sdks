package calmlenstest

import (
	"fmt"
	"maps"
	"math"
	"slices"
	"strings"

	"calmlens.com/go/calmlens"
)

// Moderation statuses of a mock Decision. OutcomeAllowed to OutcomePurged are also the reviewer
// decisions Decide takes.
const (
	// OutcomePending leaves the asset processing with moderation pending.
	OutcomePending = "pending"
	// OutcomeFailed fails processing (retryable) with moderation pending and failure reason
	// processing-error.
	OutcomeFailed = "failed"
	// OutcomeAllowed finishes processing with moderation allowed.
	OutcomeAllowed = "allowed"
	// OutcomeLimited finishes processing with moderation limited; the mock CDN serves the asset
	// like an allowed one.
	OutcomeLimited = "limited"
	// OutcomeAgeRestricted finishes processing with moderation age-restricted; the mock CDN then
	// serves the asset only with viewer claims confirming the viewer's age.
	OutcomeAgeRestricted = "age-restricted"
	// OutcomeBlocked finishes processing with moderation blocked.
	OutcomeBlocked = "blocked"
	// OutcomePurged finishes processing with moderation purged and removes the content with
	// removal reason policy.
	OutcomePurged = "purged"
)

var outcomes = []string{OutcomePending, OutcomeFailed, OutcomeAllowed, OutcomeLimited, OutcomeAgeRestricted, OutcomeBlocked, OutcomePurged}

// statusAction is the policy action that gives each decided status.
var statusAction = map[string]string{
	OutcomeAllowed: "allow", OutcomeLimited: "limit", OutcomeAgeRestricted: "age-restrict",
	OutcomeBlocked: "block", OutcomePurged: "purge",
}

// Why a decision waits for human review, for Decision.PendingReview.
const (
	// PendingReviewSampled is a decision sampled for review.
	PendingReviewSampled = "sampled"
	// PendingReviewUncertain is a decision uncertain about some categories.
	PendingReviewUncertain = "uncertain"
)

// Why the mock moderates an asset, for ModerationInput.Trigger.
const (
	// TriggerUpload is a completed upload: Assets.Create, Assets.Classify, Text.Classify or a
	// final part.
	TriggerUpload = "upload"
	// TriggerRetry is Assets.Retry queueing a failed asset again.
	TriggerRetry = "retry"
	// TriggerComplete is CompleteProcessing without a decision of its own.
	TriggerComplete = "complete"
)

// ModerationContent is the content the mock moderates.
type ModerationContent struct {
	// Bytes are the uploaded bytes, parts joined in order; nil without stored content, such as
	// a website or removed content.
	Bytes []byte
	// Text is Bytes as UTF-8 for a plaintext-document asset, otherwise nil.
	Text *string
}

// ModerationInput is what Options.Moderate receives for each asset the mock moderates.
type ModerationInput struct {
	// Asset is the asset as stored, still processing.
	Asset   *calmlens.Asset
	Content ModerationContent
	// Trigger is TriggerUpload, TriggerRetry or TriggerComplete.
	Trigger string
	// Queued is true when the API would queue the work rather than answer with the decision:
	// queued uploads, uploads of audio, video, documents, websites and plain text over 4 MiB
	// (always moderated in the background, even when the caller waits), retries and
	// CompleteProcessing.
	Queued bool
}

// DefaultModerate is the moderation used without Options.Moderate: queued work stays pending
// until CompleteProcessing, which allows it, and everything else is allowed.
func DefaultModerate(input ModerationInput) *Decision {
	if input.Queued && input.Trigger != TriggerComplete {
		return NewDecision(OutcomePending)
	}
	return NewDecision(OutcomeAllowed)
}

type flag struct {
	score      float64
	qualifiers map[string]float64
}

// Decision is a moderation decision for Options.Moderate or CompleteProcessing, started with
// NewDecision: Flag the categories it found, with their scores and qualifiers, mark the
// categories it couldn't assess with NotEvaluated, add stricter outcomes for viewers in a region
// with Region, and leave it waiting for human review with PendingReview. The calls chain. A call
// with a status, category, qualifier or score CalmLens doesn't have, a category already in the
// decision, findings, regional outcomes or a pending review on a pending or failed decision, a
// regional outcome Region refuses, or a review PendingReview refuses makes Err return an sdk/invalid-argument
// *calmlens.Error, and the mock returns that error from the call that uses the decision.
type Decision struct {
	status        string
	flags         map[string]flag
	notEvaluated  map[string]bool
	review        *pendingReview
	ocr           *ocrFindings
	linkDetection calmlens.JSON
	people        []any
	faces         []any
	regions       []any
	err           error
}

// ocrFindings is what WithOCR set: the text and where it was.
type ocrFindings struct {
	text    string
	regions []any
}

// boxJSON is box as the API's JSON has it.
func boxJSON(box calmlens.BoundingBox) calmlens.JSON {
	return calmlens.JSON{"left": box.Left, "top": box.Top, "width": box.Width, "height": box.Height}
}

// WithOCR sets the text OCR finds in an image, for an upload that turns OCR on:
// classification.ocr reports textRegions, and content.extractedText holds text when the upload
// keeps its content (an empty text leaves it null).
func (d *Decision) WithOCR(text string, textRegions ...calmlens.TextRegion) *Decision {
	regions := make([]any, 0, len(textRegions))
	for _, region := range textRegions {
		regions = append(regions, calmlens.JSON{"box": boxJSON(region.Box), "personalInformation": region.PersonalInformation})
	}
	d.ocr = &ocrFindings{text: text, regions: regions}
	return d
}

// WithLinkDetection sets the QR codes and links link detection finds in an image or text asset,
// reported as classification.linkDetection unless the upload turns link detection off. QR codes
// apply only to images: a text asset always reports none, and these links in place of the ones the
// mock reads in its text as the API does.
func (d *Decision) WithLinkDetection(qrCodes []calmlens.DetectedQRCode, links []calmlens.DetectedLink) *Decision {
	codes := make([]any, 0, len(qrCodes))
	for _, code := range qrCodes {
		codes = append(codes, calmlens.JSON{"value": code.Value, "box": boxJSON(code.Box)})
	}
	found := make([]any, 0, len(links))
	for _, link := range links {
		found = append(found, calmlens.JSON{"url": link.URL, "source": string(link.Source)})
	}
	d.linkDetection = calmlens.JSON{"qrCodes": codes, "links": found}
	return d
}

// WithPersonDetection sets the people that person detection finds in an image, reported as
// classification.personDetection when the upload turns person detection on. Without it, the
// mock finds nobody.
func (d *Decision) WithPersonDetection(people ...calmlens.DetectedPerson) *Decision {
	d.people = make([]any, 0, len(people))
	for _, person := range people {
		d.people = append(d.people, calmlens.JSON{"box": boxJSON(person.Box), "confidence": person.Confidence})
	}
	return d
}

// WithFaceDetection sets the faces that face detection finds in an image, reported as
// classification.faceDetection when the upload turns face detection on; a face's AgeRange only
// when the upload also asks for age estimation. Without it, the mock finds no faces.
func (d *Decision) WithFaceDetection(faces ...calmlens.DetectedFace) *Decision {
	d.faces = make([]any, 0, len(faces))
	for _, face := range faces {
		found := calmlens.JSON{"box": boxJSON(face.Box), "confidence": face.Confidence}
		if age := face.AgeRange; age != nil {
			found["ageRange"] = calmlens.JSON{"low": age.Low, "high": age.High}
		}
		d.faces = append(d.faces, found)
	}
	return d
}

// Region records a stricter outcome for viewers in region, as classification.moderation.regions
// reports it: status is OutcomeLimited, OutcomeAgeRestricted, OutcomeBlocked or OutcomePurged,
// rule names the regional rule and category, when given, is the category it acts on. region is a
// jurisdiction other than global: "DE", "AT", "FR", "GB", "AU" or "BR". Each call adds one
// outcome, in call order. The mock CDN applies them for the viewer's region claim. A pending or
// failed decision, another region or status, an unknown category or more than one category makes
// Err return an error.
func (d *Decision) Region(region, status, rule string, category ...string) *Decision {
	switch {
	case d.err != nil:
		return d
	case !decided(d.status):
		d.fail("a %s decision has no regional outcomes", d.status)
		return d
	case region == "global" || !slices.Contains(jurisdictions, region):
		d.fail("%q is not a regional jurisdiction", region)
		return d
	case !decided(status) || status == OutcomeAllowed || !slices.Contains(outcomes, status):
		d.fail("a regional status must be %s, %s, %s or %s, not %q", OutcomeLimited, OutcomeAgeRestricted, OutcomeBlocked, OutcomePurged, status)
		return d
	case len(category) > 1:
		d.fail("a regional outcome has at most one category")
		return d
	}
	entry := calmlens.JSON{"region": region, "status": status, "rule": rule}
	if len(category) == 1 {
		if !slices.Contains(mockCategories, category[0]) {
			d.fail("%s is not a CalmLens category", category[0])
			return d
		}
		entry["category"] = category[0]
	}
	d.regions = append(d.regions, entry)
	return d
}

// pendingReview is the review a decision waits for.
type pendingReview struct {
	reason              string
	uncertainCategories []string
}

// NewDecision starts a decision with status: OutcomePending, OutcomeFailed, OutcomeAllowed,
// OutcomeLimited, OutcomeAgeRestricted, OutcomeBlocked or OutcomePurged. A decided status alone
// reports every category evaluated with score 0.
func NewDecision(status string) *Decision {
	d := &Decision{status: status, flags: map[string]flag{}, notEvaluated: map[string]bool{}}
	if !slices.Contains(outcomes, status) {
		d.fail("status must be one of %s, not %q", strings.Join(outcomes, ", "), status)
	}
	return d
}

// Status is the decision's moderation status.
func (d *Decision) Status() string { return d.status }

// Err is the first refused call's sdk/invalid-argument error, or nil.
func (d *Decision) Err() error { return d.err }

func (d *Decision) fail(format string, args ...any) {
	if d.err == nil {
		d.err = &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument, Message: fmt.Sprintf(format, args...)}
	}
}

func isScore(score float64) bool {
	return !math.IsNaN(score) && score >= 0 && score <= 1
}

// addable checks that category can join the decision.
func (d *Decision) addable(category string) bool {
	switch {
	case d.err != nil:
		return false
	case !slices.Contains(mockCategories, category):
		d.fail("%s is not a CalmLens category", category)
	case d.status == OutcomePending || d.status == OutcomeFailed:
		d.fail("a %s decision has no findings", d.status)
	case d.notEvaluated[category]:
		d.fail("%s is already in this decision", category)
	default:
		if _, ok := d.flags[category]; ok {
			d.fail("%s is already in this decision", category)
		}
	}
	return d.err == nil
}

// Flag records findings in category with its score (0 to 1) and, optionally, scores for its
// qualifiers, such as {"violence-threat": 0.9}. The policy acts on a category at 0.5 and above,
// so flaggedCategories lists it there unless the status is allowed.
func (d *Decision) Flag(category string, score float64, qualifiers map[string]float64) *Decision {
	if !d.addable(category) {
		return d
	}
	if !isScore(score) {
		d.fail("%s's score must be from 0 to 1", category)
		return d
	}
	entry := flag{score: score, qualifiers: map[string]float64{}}
	for qualifier, qualifierScore := range qualifiers {
		if allowed := mockQualifiers[category]; !slices.Contains(allowed, qualifier) {
			// The same details as a test input's unknown qualifier.
			if d.err == nil {
				d.err = &calmlens.Error{Code: calmlens.CodeSDKInvalidArgument,
					Message: fmt.Sprintf("Unknown %s qualifier %q; choose from %s", category, qualifier, strings.Join(allowed, ", ")),
					Details: calmlens.JSON{"category": category, "qualifier": qualifier, "reason": "unknown-qualifier", "allowed": slices.Clone(allowed)}}
			}
			return d
		}
		if !isScore(qualifierScore) {
			d.fail("%s's score must be from 0 to 1", qualifier)
			return d
		}
		entry.qualifiers[qualifier] = qualifierScore
	}
	d.flags[category] = entry
	return d
}

// FlagCategory is Flag with a typed calmlens.Category.
func (d *Decision) FlagCategory(category calmlens.Category, score float64, qualifiers map[string]float64) *Decision {
	return d.Flag(string(category), score, qualifiers)
}

// NotEvaluated marks category as not assessed (not-evaluated for reason not-supported).
func (d *Decision) NotEvaluated(category string) *Decision {
	if d.addable(category) {
		d.notEvaluated[category] = true
	}
	return d
}

// NotEvaluatedCategory is NotEvaluated with a typed calmlens.Category.
func (d *Decision) NotEvaluatedCategory(category calmlens.Category) *Decision {
	return d.NotEvaluated(string(category))
}

// PendingReview leaves the decision waiting for human review, as
// classification.moderation.pendingReview reports: PendingReviewSampled, or
// PendingReviewUncertain with the categories that made it so. requestedAt is the mock clock when
// the decision is applied. MockServerClient.Decide, the review queue's decision, and
// Assets.Decide each settle the review and clear it, as with the API. A pending or failed decision, another reason, uncertain
// categories on a sampled review or an unknown category makes Err return an error.
func (d *Decision) PendingReview(reason string, uncertainCategories ...string) *Decision {
	switch {
	case d.err != nil:
		return d
	case !decided(d.status):
		d.fail("a %s decision can't wait for review", d.status)
		return d
	case reason != PendingReviewSampled && reason != PendingReviewUncertain:
		d.fail("reason must be %s or %s, not %q", PendingReviewSampled, PendingReviewUncertain, reason)
		return d
	case reason == PendingReviewSampled && len(uncertainCategories) > 0:
		d.fail("a sampled review has no uncertain categories")
		return d
	}
	for _, category := range uncertainCategories {
		if !slices.Contains(mockCategories, category) {
			d.fail("%s is not a CalmLens category", category)
			return d
		}
	}
	d.review = &pendingReview{reason: reason, uncertainCategories: slices.Clone(uncertainCategories)}
	return d
}

// PendingReviewCategories is PendingReview with typed calmlens.Category values.
func (d *Decision) PendingReviewCategories(reason string, uncertainCategories ...calmlens.Category) *Decision {
	names := make([]string, len(uncertainCategories))
	for i, category := range uncertainCategories {
		names[i] = string(category)
	}
	return d.PendingReview(reason, names...)
}

// scoreToLikelihood is the likelihood the API reports for a score.
func scoreToLikelihood(score float64) string {
	switch {
	case score >= 0.8:
		return "very-likely"
	case score >= 0.6:
		return "likely"
	case score >= 0.4:
		return "possible"
	case score >= 0.2:
		return "unlikely"
	}
	return "very-unlikely"
}

// decided is whether the status finishes processing with a decision.
func decided(status string) bool { return status != OutcomePending && status != OutcomeFailed }

// report is the moderation report fields a decided asset gets, as the API sends them: every
// category (unflagged ones evaluated with score 0), the policy's actions
// and flaggedCategories. requestedAt is when a pending review joined the queue. It is nil for
// pending and failed decisions.
func (d *Decision) report(requestedAt int64) calmlens.JSON {
	if !decided(d.status) {
		return nil
	}
	action := func(score float64) string {
		if d.status != OutcomeAllowed && score >= 0.5 {
			return statusAction[d.status]
		}
		return "allow"
	}
	categories := calmlens.JSON{}
	policyCategories := calmlens.JSON{}
	flagged := []any{}
	for _, category := range mockCategories {
		if d.notEvaluated[category] {
			categories[category] = calmlens.JSON{"status": "not-evaluated", "reason": "not-supported"}
			continue
		}
		entry := d.flags[category]
		evaluated := calmlens.JSON{"status": "evaluated", "likelihood": scoreToLikelihood(entry.score), "score": entry.score}
		if len(entry.qualifiers) > 0 {
			qualifiers := calmlens.JSON{}
			for qualifier, score := range entry.qualifiers {
				qualifiers[qualifier] = calmlens.JSON{"status": "evaluated", "someScore": score, "likelihood": scoreToLikelihood(score)}
			}
			evaluated["qualifiers"] = qualifiers
		}
		categories[category] = evaluated
		sourceKind := "below-threshold"
		if entry.score >= 0.5 {
			sourceKind = "default"
		}
		policyCategories[category] = calmlens.JSON{
			"score": entry.score, "action": action(entry.score), "source": calmlens.JSON{"kind": sourceKind},
			// The mock keeps no policies: the category's setting is the decision's own action.
			"settings": calmlens.JSON{"action": statusAction[d.status], "allowances": []any{}, "restrictions": []any{}},
		}
		if action(entry.score) != "allow" {
			flagged = append(flagged, category)
		}
	}
	var review any
	if d.review != nil {
		uncertain := []any{}
		for _, category := range d.review.uncertainCategories {
			uncertain = append(uncertain, category)
		}
		review = calmlens.JSON{"requestedAt": requestedAt, "reason": d.review.reason, "uncertainCategories": uncertain}
	}
	return calmlens.JSON{
		"pendingReview": review,
		"raw":           calmlens.JSON{"categories": categories, "hashMatches": []any{}},
		"decidedBy":     string(calmlens.ModerationDeciderAutomated), "review": nil,
		"flaggedCategories": flagged, "masked": false,
		"automated": calmlens.JSON{
			"decision": d.status, "source": "policy", "rule": nil, "explanationComplete": true,
			// The mock keeps no policies, so no policy is named.
			"policy":     nil,
			"categories": policyCategories, "flaggedCategories": slices.Clone(flagged),
		},
		"regions": d.regionsJSON(),
	}
}

// regionsJSON is the report's regions: a copy of the Region entries, empty without any.
func (d *Decision) regionsJSON() []any {
	regions := []any{}
	for _, entry := range d.regions {
		regions = append(regions, maps.Clone(entry.(calmlens.JSON)))
	}
	return regions
}

// flaggedCategories is the report's flaggedCategories, empty when undecided.
func (d *Decision) flaggedCategories() []any {
	report := d.report(0)
	if report == nil {
		return []any{}
	}
	return report["flaggedCategories"].([]any)
}
