package calmlenstest

import (
	"context"
	"errors"
	"slices"
	"testing"

	"calmlens.com/go/calmlens"
)

func TestDecisionCategoryHelpers(t *testing.T) {
	c, err := NewServerClient(Options{
		Moderate: func(input ModerationInput) *Decision {
			return NewDecision(OutcomeBlocked).
				FlagCategory(calmlens.CategoryViolence, 0.91, map[string]float64{"violence-threat": 0.88}).
				NotEvaluatedCategory(calmlens.CategoryPersonalInformation).
				PendingReviewCategories(PendingReviewUncertain, calmlens.CategoryViolence, calmlens.CategoryHarassment)
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	asset, err := c.Text.Classify(context.Background(), calmlens.ClassifyTextOptions{Text: "hello"})
	if err != nil {
		t.Fatal(err)
	}
	mod := asset.Classification.Moderation
	if mod.Decision == nil || *mod.Decision != calmlens.ModerationDecisionBlocked {
		t.Fatalf("decision = %v, want blocked", mod.Decision)
	}
	if !slices.Equal(mod.FlaggedCategories, []calmlens.Category{calmlens.CategoryViolence}) {
		t.Fatalf("flaggedCategories = %v", mod.FlaggedCategories)
	}
	if got := mod.Raw.Categories[calmlens.CategoryViolence]; got.Score == nil || *got.Score != 0.91 {
		t.Fatalf("violence category = %+v", got)
	}
	if got := mod.Raw.Categories[calmlens.CategoryPersonalInformation]; got.Status != calmlens.ResultNotEvaluated || got.Reason != calmlens.ReasonNotSupported {
		t.Fatalf("personal-information = %+v", got)
	}
	if mod.PendingReview == nil || mod.PendingReview.Reason != calmlens.PendingReviewReasonUncertain ||
		!slices.Equal(mod.PendingReview.UncertainCategories, []calmlens.Category{calmlens.CategoryViolence, calmlens.CategoryHarassment}) {
		t.Fatalf("pendingReview = %+v", mod.PendingReview)
	}

	for _, invalid := range []*Decision{
		NewDecision(OutcomeBlocked).FlagCategory(calmlens.Category("made-up"), 0.8, nil),
		NewDecision(OutcomeBlocked).NotEvaluatedCategory(calmlens.Category("made-up")),
		NewDecision(OutcomeLimited).PendingReviewCategories(PendingReviewUncertain, calmlens.Category("made-up")),
	} {
		var sdkErr *calmlens.Error
		if !errors.As(invalid.Err(), &sdkErr) || sdkErr.Code != calmlens.CodeSDKInvalidArgument {
			t.Fatalf("expected sdk/invalid-argument, got %v", invalid.Err())
		}
	}
}
