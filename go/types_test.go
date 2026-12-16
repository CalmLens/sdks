package calmlens

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestAssetTypedFieldsDecode(t *testing.T) {
	var a Asset
	err := json.Unmarshal([]byte(`{"id":"a","uploaderId":"upl-1","content":{"status":"removed","removalReason":"policy","updatedAt":1760000000600,"format":"image/png","extension":"png","sizeInBytes":2048,"checksums":{"sha256":"abc","md5":null},"width":640,"height":480,"perceptualHash":"ph","perceptualHashQuality":88,"rendered":{"kind":"audio","format":"audio/mp4","width":null,"height":null,"peaks":[0.25,1]},"hls":{"status":"ready","reason":null,"renditions":[{"kind":"audio","width":null,"height":null,"bandwidth":128000,"codecs":"mp4a.40.2"}]},"captions":{"language":"en"},"preview":{"width":1200,"height":300,"thumbhash":"th","averageColor":"#fff"},"safetyHold":{"placedAt":1760000000000,"reason":"suspected-illegal-content","disposedAt":null},"extractedText":{"type":"document","id":"doc-1"}},"upload":{"status":"completed","updatedAt":1760000000500,"partsReceived":3},"classification":{"status":"completed","updatedAt":1760000000500,"moderation":{"history":[{"type":"moderated","at":1760000000500,"actor":{"type":"automated","id":null,"name":null},"decision":"allowed","source":"hash-list","categories":[]},{"type":"decided","at":1760000000700,"actor":{"type":"user","id":"user-1","name":"Sam"},"decision":"age-restricted","previousDecision":"allowed","applied":true,"note":"Fine","categories":["sexual"],"reviewId":null,"appealId":null}],"decision":"age-restricted","decidedBy":"reviewer","flaggedCategories":["sexual"],"automated":{"decision":"allowed","source":"hash-list","policy":null,"rule":null,"explanationComplete":true,"categories":{},"flaggedCategories":[]},"review":{"decision":"age-restricted","categories":["sexual"],"note":"Fine","at":1760000000700,"actor":{"type":"user","id":"user-1","name":"Sam"},"reviewId":null,"appealId":null},"regions":[{"region":"DE","status":"blocked","rule":"de-jugendschutz","category":"violence"}],"raw":{"categories":{"sexual":{"status":"evaluated","score":0.9,"likelihood":"very-likely","qualifiers":{"sexual-nudity":{"status":"evaluated","someScore":0.8,"allScore":0.5,"likelihood":"likely"},"sexual-fictional":{"status":"not-evaluated","reason":"not-supported"}}},"hate":{"status":"not-evaluated","reason":"unavailable"}},"hashMatches":[{"source":"hash-list","hashListId":"list-1","hashListEntryId":"entry-1","distance":4,"action":"block"}]}},"linkDetection":{"status":"evaluated","qrCodes":[{"value":"https://example.com","box":{"left":0.1,"top":0.2,"width":0.3,"height":0.4}}],"links":[{"url":"https://example.com","source":"qr-code"}]},"aiGeneratedDetection":{"status":"evaluated","provenance":"ai-generated","signals":[{"kind":"c2pa","value":"trainedAlgorithmicMedia"}]},"ocr":{"status":"evaluated","textRegions":[{"box":{"left":0.5,"top":0.5,"width":0.1,"height":0.1},"personalInformation":true}]},"completedAt":1760000000700}}`), &a)
	if err != nil {
		t.Fatal(err)
	}
	if p := a.Classification; p.Status != ClassificationStatusCompleted || *p.UpdatedAt != 1760000000500 || *a.Upload.PartsReceived != 3 {
		t.Fatalf("processing: %+v", p)
	}
	if m := a.Classification.Moderation; *m.Decision != ModerationDecisionAgeRestricted || len(m.History) != 2 || *a.Classification.CompletedAt != 1760000000700 {
		t.Fatalf("moderation: %+v", m)
	}
	if moderated := a.Classification.Moderation.History[0]; moderated.Type != AssetHistoryModerated || *moderated.Decision != ModerationDecisionAllowed || *moderated.Source != DecisionSource("hash-list") || moderated.Actor.Type != ActorAutomated || moderated.Actor.Name != nil {
		t.Fatalf("moderated: %+v", moderated)
	}
	if review := a.Classification.Moderation.History[1]; review.Type != AssetHistoryDecided || *review.Decision != ModerationDecisionAgeRestricted || *review.PreviousDecision != ModerationDecisionAllowed ||
		*review.Note != "Fine" || review.At != 1760000000700 || !*review.Applied || !sameJSON(review.Categories, []Category{"sexual"}) ||
		review.Actor.Type != ActorUser || *review.Actor.ID != "user-1" || *review.Actor.Name != "Sam" || review.ReviewID != nil {
		t.Fatalf("review: %+v", review)
	}
	if m := a.Classification.Moderation; *m.DecidedBy != ModerationDeciderReviewer || m.Automated.Decision != ModerationDecisionAllowed ||
		!reflect.DeepEqual(m.FlaggedCategories, []Category{CategorySexual}) || len(m.Automated.FlaggedCategories) != 0 ||
		!sameJSON(m.Regions, []RegionalDecision{{Region: "DE", Status: ModerationDecisionBlocked, Rule: "de-jugendschutz", Category: "violence"}}) {
		t.Fatalf("automated and regional statuses: %+v", m)
	}
	if r := a.Classification.Moderation.Review; r.Decision != ModerationDecisionAgeRestricted || !reflect.DeepEqual(r.Categories, []Category{CategorySexual}) || *r.Note != "Fine" ||
		r.At != 1760000000700 || r.Actor.Type != ActorUser || *r.Actor.ID != "user-1" || r.ReviewID != nil || r.AppealID != nil {
		t.Fatalf("review in force: %+v", r)
	}
	content := a.Content
	if content.Status != ContentStatusRemoved || *content.RemovalReason != ContentRemovalReasonPolicy || *content.UpdatedAt != 1760000000600 ||
		*content.Format != "image/png" || *content.Extension != "png" || *content.SizeInBytes != 2048 {
		t.Fatalf("content: %+v", content)
	}
	if *a.UploaderID != "upl-1" || *content.Checksums.SHA256 != "abc" || content.Checksums.MD5 != nil {
		t.Fatalf("checksums: %+v", content.Checksums)
	}
	if *content.PerceptualHash != "ph" || *content.PerceptualHashQuality != 88 || *content.Width != 640 || *content.Height != 480 || content.DurationSeconds != nil {
		t.Fatalf("content details: %+v", content)
	}
	if r := content.Rendered; r.Kind != AssetRenderedKindAudio || r.Format != "audio/mp4" || r.Width != nil || len(r.Peaks) != 2 || r.Peaks[1] != 1 {
		t.Fatalf("rendered: %+v", r)
	}
	if h := content.HLS; h.Status != "ready" || h.Reason != nil || len(h.Renditions) != 1 || h.Renditions[0].Kind != AssetHlsRenditionKindAudio || h.Renditions[0].Bandwidth != 128000 || h.Renditions[0].Codecs != "mp4a.40.2" {
		t.Fatalf("hls: %+v", h)
	}
	if c := content.Captions; c == nil || c.Language == nil || *c.Language != "en" {
		t.Fatalf("captions: %+v", c)
	}
	if p := content.Preview; *p.Width != 1200 || *p.Height != 300 || *p.Thumbhash != "th" || *p.AverageColor != "#fff" {
		t.Fatalf("preview: %+v", p)
	}
	if h := content.SafetyHold; h.PlacedAt != 1760000000000 || h.Reason != SafetyHoldReasonSuspectedIllegalContent || h.DisposedAt != nil {
		t.Fatalf("safety hold: %+v", h)
	}
	if x := content.ExtractedText; x.Type != ExtractedTextDocument || *x.ID != "doc-1" || x.Content != nil {
		t.Fatalf("extracted text: %+v", x)
	}
	report := a.Classification.Moderation
	sexual := report.Raw.Categories[CategorySexual]
	nudity, fictional := sexual.Qualifiers[QualifierSexualNudity], sexual.Qualifiers[QualifierSexualFictional]
	if nudity.Status != ResultEvaluated || *nudity.SomeScore != 0.8 || *nudity.AllScore != 0.5 || nudity.Likelihood != LikelihoodLikely {
		t.Fatalf("nudity: %+v", nudity)
	}
	if fictional.Status != ResultNotEvaluated || fictional.Reason != ReasonNotSupported || fictional.SomeScore != nil {
		t.Fatalf("fictional: %+v", fictional)
	}
	if hate := report.Raw.Categories[CategoryHate]; hate.Reason != ReasonUnavailable || hate.Score != nil || hate.Qualifiers != nil {
		t.Fatalf("hate: %+v", hate)
	}
	if !sameJSON(report.Raw.HashMatches, []HashMatch{{Source: HashMatchSourceHashList, HashListID: "list-1", HashListEntryID: "entry-1", Distance: 4, Action: HashListActionBlock}}) ||
		*report.Automated.Source != DecisionSourceHashList {
		t.Fatalf("hash matches: %+v, decision %+v", report.Raw.HashMatches, report)
	}
	links := a.Classification.LinkDetection
	if links.Status != ResultEvaluated || !sameJSON(links.QRCodes, []DetectedQRCode{{Value: "https://example.com", Box: BoundingBox{Left: 0.1, Top: 0.2, Width: 0.3, Height: 0.4}}}) ||
		!sameJSON(links.Links, []DetectedLink{{URL: "https://example.com", Source: "qr-code"}}) {
		t.Fatalf("link detection: %+v", links)
	}
	if ai := a.Classification.AIGeneratedDetection; ai.Provenance != "ai-generated" || !sameJSON(ai.Signals, []ProvenanceSignal{{Kind: "c2pa", Value: "trainedAlgorithmicMedia"}}) {
		t.Fatalf("AI-generated detection: %+v", ai)
	}
	if ocr := a.Classification.OCR; ocr.Status != ResultEvaluated || !sameJSON(ocr.TextRegions, []TextRegion{{Box: BoundingBox{Left: 0.5, Top: 0.5, Width: 0.1, Height: 0.1}, PersonalInformation: true}}) {
		t.Fatalf("OCR: %+v", ocr)
	}
}

func TestExtractedTextInlineDecode(t *testing.T) {
	var a Asset
	if err := json.Unmarshal([]byte(`{"content":{"extractedText":{"type":"string","content":"hello"}}}`), &a); err != nil {
		t.Fatal(err)
	}
	if x := a.Content.ExtractedText; x.Type != ExtractedTextString || *x.Content != "hello" || x.ID != nil {
		t.Fatalf("%+v", x)
	}
}

func TestProcessingOptionsEncodeOnlySetFields(t *testing.T) {
	c, h := setup(t)
	options := &ProcessingOptions{
		Features: &ProcessingFeatures{OCR: &OCRFeatureOptions{Enabled: true}, PersonDetection: &PersonDetectionFeatureOptions{Enabled: false}, Streaming: &StreamingFeatureOptions{Enabled: false}},
	}
	_, err := c.Assets.Create(context.Background(), SubmitAssetOptions{Name: "n", UploaderID: Ptr("upl-1"), ProcessingOptions: options, Content: &Content{Type: "text/plain", PlainText: Ptr("x")}})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]any{"features": map[string]any{"ocr": map[string]any{"enabled": true}, "personDetection": map[string]any{"enabled": false}, "streaming": map[string]any{"enabled": false}}}
	if sent := h.body(); !reflect.DeepEqual(sent["processingOptions"], want) || sent["uploaderId"] != "upl-1" {
		t.Fatalf("text body %s", h.bodies[len(h.bodies)-1])
	}
	if _, err = c.Assets.Create(context.Background(), SubmitAssetOptions{Name: "site", URL: "https://example.com", UploaderID: Ptr("upl-2"), ProcessingOptions: &ProcessingOptions{RetainContent: Ptr(true)}}); err != nil {
		t.Fatal(err)
	}
	body := h.body()
	if body["uploaderId"] != "upl-2" || !reflect.DeepEqual(body["processingOptions"], map[string]any{"retainContent": true}) {
		t.Fatalf("URL body %v", body)
	}
}

func TestClassifyTextForwardsUploader(t *testing.T) {
	c, h := setup(t)
	if _, err := c.Text.Classify(context.Background(), ClassifyTextOptions{Text: "hi", UploaderID: Ptr("upl-1")}); err != nil {
		t.Fatal(err)
	}
	if got := h.body()["uploaderId"]; got != "upl-1" {
		t.Fatalf("uploaderId %q", got)
	}
}

// The SDK can't read the earlier posts, so it sends every reference for CalmLens to choose from.
func TestClassifyTextSendsEveryContextReference(t *testing.T) {
	c, h := setup(t)
	items := make([]ModerationContextItem, 7)
	for i := range items {
		items[i] = ModerationContextItem{AssetID: fmt.Sprintf("asset-%d", i)}
	}
	if _, err := c.Text.Classify(context.Background(), ClassifyTextOptions{Text: "hi", Context: &ModerationContext{Items: items}}); err != nil {
		t.Fatal(err)
	}
	var sent struct {
		Context struct {
			Items []map[string]any `json:"items"`
		} `json:"context"`
	}
	if err := json.Unmarshal(h.bodies[len(h.bodies)-1], &sent); err != nil {
		t.Fatal(err)
	}
	want := make([]map[string]any, len(items))
	for i := range items {
		want[i] = map[string]any{"assetId": fmt.Sprintf("asset-%d", i)}
	}
	if !reflect.DeepEqual(sent.Context.Items, want) {
		t.Fatalf("sent %v", sent.Context.Items)
	}
}

func TestUpdateAssetSendsOnlySetFields(t *testing.T) {
	c, h := setup(t)
	_, err := c.Assets.Update(context.Background(), UpdateAssetOptions{
		AssetID:    "a",
		Name:       Ptr("renamed"),
		ExternalID: Null[string](),
		Tags:       Set([]string{}),
		Metadata:   Set(map[string]any{"k": 1}),
		Visibility: Set(VisibilityPublic),
	})
	if err != nil {
		t.Fatal(err)
	}
	want := `{"externalId":null,"metadata":{"k":1},"name":"renamed","tags":[],"visibility":"public"}`
	if got := string(h.bodies[0]); got != want || h.last().Method != "PATCH" || h.last().URL.EscapedPath() != "/v1/assets/a" {
		t.Fatalf("got %s %s %s", h.last().Method, h.last().URL.EscapedPath(), got)
	}
	if _, err = c.Assets.Update(context.Background(), UpdateAssetOptions{AssetID: "a"}); err != nil || string(h.bodies[1]) != "{}" {
		t.Fatalf("empty update sent %s (%v)", h.bodies[1], err)
	}
}

func TestPatchDecodesAbsentNullAndValue(t *testing.T) {
	var options UpdateAssetOptions
	if err := json.Unmarshal([]byte(`{"assetId":"a","externalId":null,"tags":["x"]}`), &options); err != nil {
		t.Fatal(err)
	}
	tags, ok := options.Tags.Value()
	if options.AssetID != "a" || !options.ExternalID.IsNull() || !ok || !reflect.DeepEqual(tags, []string{"x"}) || options.ExternalURL.IsSet() || options.Name != nil {
		t.Fatalf("%+v", options)
	}
	if _, ok = options.ExternalID.Value(); ok {
		t.Fatal("a null patch reported a value")
	}
}

func TestImageTransformOptionsSerialize(t *testing.T) {
	cases := []struct {
		options ImageTransformOptions
		want    string
	}{
		{ImageTransformOptions{Format: ImageFormatPNG, Width: Ptr(1024), Fit: ImageFitScaleDown, Gravity: &ImageGravity{Side: "face"}, Trim: &ImageTrim{Border: &ImageTrimBorder{}}},
			"fit=scale-down,format=png,gravity=face,trim=border,width=1024"},
		{ImageTransformOptions{Rotate: Ptr(0), Gravity: &ImageGravity{Mode: "box-center", X: Ptr(0.25), Y: Ptr(0.5)}, Border: &ImageBorder{Color: "#fff", Width: Ptr(2.0)}},
			"border.color=fff,border.width=2,gravity.mode=box-center,gravity.x=0.25,gravity.y=0.5,rotate=0"},
		{ImageTransformOptions{Trim: &ImageTrim{Top: Ptr(10.0), Border: &ImageTrimBorder{}}},
			"trim.border=true,trim.top=10"},
		{ImageTransformOptions{Trim: &ImageTrim{Border: &ImageTrimBorder{Color: "#000", Keep: Ptr(1.0)}}},
			"trim.border.color=000,trim.border.keep=1"},
		{ImageTransformOptions{Dpr: Ptr(1.5), Anim: Ptr(false), Quality: &ImageQuality{Level: ImageQualityLow}},
			"anim=false,dpr=1.5,quality=low"},
		{ImageTransformOptions{Quality: &ImageQuality{Value: 80}, Background: "#FFAA00"},
			"background=ffaa00,quality=80"},
		{ImageTransformOptions{Sprite: &ImageSprite{Enabled: Ptr(true)}, Duotone: &ImageDuotone{Dark: "#112233", Light: "#AABBCC"}, Shadow: &ImageDropShadow{Blur: Ptr(8.5), X: Ptr(4), Y: Ptr(-2), Color: "#00000080"}},
			"duotone.dark=112233,duotone.light=aabbcc,shadow.blur=8.5,shadow.color=00000080,shadow.x=4,shadow.y=-2,sprite=true"},
		{ImageTransformOptions{Sprite: &ImageSprite{Columns: Ptr(4), Rows: Ptr(5), Width: Ptr(160), Interval: Ptr(2.5)}},
			"sprite.columns=4,sprite.interval=2.5,sprite.rows=5,sprite.width=160"},
		{ImageTransformOptions{Overlays: []ImageOverlay{{Text: "Hi", Align: ImageOverlayTextAlignCenter, StrokeColor: "#123456", StrokeWidth: Ptr(1.5), Radius: &ImageRadius{Pixels: Ptr(8)}, Rotate: Ptr(-15), Tile: Ptr(true), Gap: Ptr(12)}}},
			"overlays.0.align=center,overlays.0.gap=12,overlays.0.radius=8,overlays.0.rotate=-15,overlays.0.strokeColor=123456,overlays.0.strokeWidth=1.5,overlays.0.text=Hi,overlays.0.tile=true"},
		{ImageTransformOptions{Overlays: []ImageOverlay{{Asset: "logo", Radius: &ImageRadius{Mode: ImageOverlayRadiusModeMax}}}},
			"overlays.0.asset=logo,overlays.0.radius=max"},
	}
	for _, c := range cases {
		got, err := serializeTransform(c.options)
		if err != nil || got != c.want {
			t.Errorf("got %q (%v), want %q", got, err, c.want)
		}
	}
}

func TestImageTransformOptionsDecode(t *testing.T) {
	var options ImageTransformOptions
	err := json.Unmarshal([]byte(`{"gravity":"left","trim":"border","border":{"color":"red"}}`), &options)
	if err != nil || options.Gravity.Side != "left" || options.Trim.Border == nil || *options.Trim.Border != (ImageTrimBorder{}) || options.Border.Color != "red" {
		t.Fatalf("%+v %v", options, err)
	}
	err = json.Unmarshal([]byte(`{"gravity":{"mode":"remainder","x":0.1},"trim":{"left":4,"border":false}}`), &options)
	if err != nil || options.Gravity.Side != "" || options.Gravity.Mode != "remainder" || *options.Gravity.X != 0.1 || options.Gravity.Y != nil ||
		*options.Trim.Left != 4 || options.Trim.Border != nil {
		t.Fatalf("%+v %v", options, err)
	}
	err = json.Unmarshal([]byte(`{"trim":{"border":{"tolerance":0.3}}}`), &options)
	if err != nil || *options.Trim.Border.Tolerance != 0.3 {
		t.Fatalf("%+v %v", options, err)
	}
	err = json.Unmarshal([]byte(`{"sprite":true,"duotone":{"dark":"#111","light":"#eee"},"shadow":{"blur":4,"x":2,"y":3,"color":"#000"},"overlays":[{"align":"right","strokeColor":"#fff","strokeWidth":2,"radius":12,"rotate":90,"gap":6}]}`), &options)
	if err != nil || options.Sprite == nil || options.Sprite.Enabled == nil || !*options.Sprite.Enabled ||
		options.Duotone == nil || options.Duotone.Dark != "#111" || options.Duotone.Light != "#eee" ||
		options.Shadow == nil || *options.Shadow.Blur != 4 || *options.Shadow.X != 2 || *options.Shadow.Y != 3 || options.Shadow.Color != "#000" ||
		len(options.Overlays) != 1 || options.Overlays[0].Align != ImageOverlayTextAlignRight ||
		options.Overlays[0].StrokeColor != "#fff" || *options.Overlays[0].StrokeWidth != 2 ||
		options.Overlays[0].Radius == nil || *options.Overlays[0].Radius.Pixels != 12 ||
		*options.Overlays[0].Rotate != 90 || *options.Overlays[0].Gap != 6 {
		t.Fatalf("%+v %v", options, err)
	}
	err = json.Unmarshal([]byte(`{"sprite":{"columns":3,"rows":4,"width":120,"interval":1.5},"overlays":[{"radius":"max"}]}`), &options)
	if err != nil || options.Sprite.Enabled != nil || *options.Sprite.Columns != 3 || *options.Sprite.Rows != 4 || *options.Sprite.Width != 120 || *options.Sprite.Interval != 1.5 ||
		options.Overlays[0].Radius == nil || options.Overlays[0].Radius.Mode != ImageOverlayRadiusModeMax || options.Overlays[0].Radius.Pixels != nil {
		t.Fatalf("%+v %v", options, err)
	}
	var badSprite ImageSprite
	if err := json.Unmarshal([]byte(`123`), &badSprite); err == nil {
		t.Fatal("expected error decoding number into ImageSprite")
	}
	var badRadius ImageRadius
	if err := json.Unmarshal([]byte(`1.5`), &badRadius); err == nil {
		t.Fatal("expected error decoding float into ImageRadius")
	}
}

func TestEnsureLensSendsTypedTransform(t *testing.T) {
	c, h := setup(t)
	lens := EnsureLensOptions{Identifier: "thumb", Name: "Thumb", Type: LensTypeImage, Active: Ptr(true),
		Transform: ImageTransformOptions{Format: ImageFormatAVIF, Width: Ptr(128)}}
	h.result = JSON{"lenses": []JSON{{"id": "l", "identifier": "thumb", "name": "Thumb", "type": "image", "active": true,
		"transform": JSON{"format": "avif", "width": 128}}}}
	result, err := c.Lenses.Ensure(context.Background(), EnsureLensesOptions{Lenses: []EnsureLensOptions{lens}})
	if err != nil {
		t.Fatal(err)
	}
	want := `{"lenses":[{"identifier":"thumb","name":"Thumb","description":null,"type":"image","active":true,"transform":{"format":"avif","width":128}}]}`
	if string(h.bodies[0]) != want {
		t.Fatalf("sent %s", h.bodies[0])
	}
	if result[0].Transform.(JSON)["format"] != ImageFormatAVIF {
		t.Fatalf("decoded %+v", result[0].Transform)
	}
}

func TestEventFactsDecode(t *testing.T) {
	var page EventsPage
	err := json.Unmarshal([]byte(`{
  "items": [
    {
      "id": "e",
      "type": "asset.classified",
      "severity": "high",
      "resource": {"kind": "asset", "id": "a", "sequence": 1},
      "facts": [
        {
          "key": "asset-name",
          "value": "cat.jpg",
          "url": "/assets/a"
        },
        {
          "key": "flagged-categories",
          "value": [
            "sexual",
            "hate"
          ]
        },
        {
          "key": "moderation-status",
          "value": "blocked"
        }
      ]
    },
    {
      "id": "u",
      "type": "usage.free-uploads-exhausted",
      "severity": "high",
      "facts": [
        {
          "key": "limit",
          "value": 9007199254740993
        },
        {
          "key": "used",
          "value": 10
        },
        {
          "key": "organisation-id",
          "value": "user-1"
        }
      ]
    }
  ],
  "nextCursor": "c",
  "hasMore": false
}`), &page)
	if err != nil {
		t.Fatal(err)
	}
	flagged := page.Items[0]
	var facts AssetClassifiedFacts
	if err = flagged.Facts.Decode(&facts); err != nil {
		t.Fatal(err)
	}
	if *facts.AssetName != "cat.jpg" || !reflect.DeepEqual(facts.FlaggedCategories, []Category{CategorySexual, CategoryHate}) || facts.ModerationStatus != ModerationStatusBlocked || facts.AssetType != nil {
		t.Fatalf("%+v", facts)
	}
	name, ok := flagged.Facts.Get(FactAssetName)
	if text, isText := name.Text(); !ok || !isText || text != "cat.jpg" || *name.URL != "/assets/a" {
		t.Fatalf("%+v", name)
	}
	categories, _ := flagged.Facts.Get(FactFlaggedCategories)
	if list, ok := categories.Strings(); !ok || !reflect.DeepEqual(list, []string{"sexual", "hate"}) {
		t.Fatalf("%+v", categories)
	}
	if flagged.Resource.ID != "a" || flagged.Facts.IsTest() {
		t.Fatalf("%+v", flagged)
	}
	var usage UsageFreeUploadsExhaustedFacts
	if err = page.Items[1].Facts.Decode(&usage); err != nil || usage.Limit != 9007199254740993 || usage.Used != 10 || usage.OrganisationID != "user-1" {
		t.Fatalf("%+v %v", usage, err)
	}
	if err = page.Items[1].Facts.Decode(&AssetClassifiedFacts{}); CodeOf(err) != "" {
		t.Fatalf("unrelated keys are ignored, got %v", err)
	}
	if err = (EventFacts{{Key: FactLimit, Value: "many"}}).Decode(&UsageFreeUploadsExhaustedFacts{}); CodeOf(err) != CodeSDKInvalidResponse {
		t.Fatalf("mismatched value: %v", err)
	}
}

func TestEventFactsDecodeTeamAPIKeyAndUsageEvents(t *testing.T) {
	var page EventsPage
	err := json.Unmarshal([]byte(`{"items":[
		{"id":"d","type":"api-key.deleted","severity":"low","actor":{"type":"user","id":"user-1"},"facts":[{"key":"key-id","value":"key-1"},{"key":"key-name","value":"CI"}]},
		{"id":"m","type":"project.member-left","severity":"low","actor":{"type":"user","id":"user-2"},"facts":[{"key":"member-user-id","value":"user-2"},{"key":"role","value":"editor"}]},
		{"id":"p","type":"uploader.daily-limit-reached","severity":"low","actor":{"type":"system","id":null},"facts":[{"key":"uploader-id","value":"p1"},{"key":"uploader-name","value":"Avatars"},{"key":"daily-limit","value":500}]},
		{"id":"u","type":"usage.uploads-paused","severity":"high","actor":{"type":"system","id":null},"facts":[{"key":"reason","value":"usage-cap"},{"key":"resumes-at","value":1793491200000}]},
		{"id":"t","type":"project.transferred","severity":"high","actor":{"type":"user","id":"user-1"},"facts":[{"key":"previous-organisation-id","value":"org-1"},{"key":"previous-organisation-name","value":"Studio North"},{"key":"organisation-id","value":"org-2"},{"key":"organisation-name","value":"Acme"},{"key":"method","value":"move"},{"key":"api-keys-revoked","value":0},{"key":"connectors-paused","value":0}]},
		{"id":"c","type":"connector.disabled","severity":"high","actor":{"type":"system","id":null},"facts":[{"key":"connector-id","value":"conn-1"},{"key":"connector-name","value":"Alerts"},{"key":"connector-type","value":"slack"},{"key":"consecutive-failures","value":10}]}],
		"nextCursor":"c","hasMore":false}`), &page)
	if err != nil {
		t.Fatal(err)
	}
	types := []EventType{EventAPIKeyDeleted, EventProjectMemberLeft, EventUploaderDailyLimitReached, EventUsageUploadsPaused, EventProjectTransferred, EventConnectorDisabled}
	for i, want := range types {
		if page.Items[i].Type != want {
			t.Fatalf("item %d type %q, want %q", i, page.Items[i].Type, want)
		}
	}
	if actor := page.Items[0].Actor; actor.Type != ActorUser || actor.ID == nil || *actor.ID != "user-1" {
		t.Fatalf("user actor %+v", actor)
	}
	if actor := page.Items[2].Actor; actor.Type != ActorSystem || actor.ID != nil {
		t.Fatalf("system actor %+v", actor)
	}
	var deleted APIKeyRevokedFacts
	if err = page.Items[0].Facts.Decode(&deleted); err != nil || deleted.KeyID != "key-1" || *deleted.KeyName != "CI" {
		t.Fatalf("deleted %+v %v", deleted, err)
	}
	var left ProjectMemberRemovedFacts
	if err = page.Items[1].Facts.Decode(&left); err != nil || left.MemberUserID != "user-2" || left.Role != "editor" || left.MemberName != nil {
		t.Fatalf("left %+v %v", left, err)
	}
	var uploader UploaderDailyLimitReachedFacts
	if err = page.Items[2].Facts.Decode(&uploader); err != nil || uploader.DailyLimit != 500 || uploader.UploaderName != "Avatars" {
		t.Fatalf("uploader %+v %v", uploader, err)
	}
	var paused UsageUploadsPausedFacts
	if err = page.Items[3].Facts.Decode(&paused); err != nil || paused.Reason != "usage-cap" || paused.ResumesAt == nil || *paused.ResumesAt != 1793491200000 {
		t.Fatalf("paused %+v %v", paused, err)
	}
	if resumes, ok := page.Items[3].Facts.Get(FactResumesAt); !ok || resumes.Key != "resumes-at" {
		t.Fatalf("FactResumesAt %v", resumes)
	}
	var transferred ProjectTransferredFacts
	if err = page.Items[4].Facts.Decode(&transferred); err != nil || transferred.Method != TransferMethodMove || transferred.OrganisationName != "Acme" || transferred.PreviousOrganisationID != "org-1" {
		t.Fatalf("transferred %+v %v", transferred, err)
	}
	var disabled ConnectorDisabledFacts
	if err = page.Items[5].Facts.Decode(&disabled); err != nil || disabled.ConnectorType != ConnectorTypeSlack || disabled.ConsecutiveFailures != 10 || disabled.LastError != nil {
		t.Fatalf("disabled %+v %v", disabled, err)
	}
}

func TestEventFactsDecodeAssetDecisionsAndBatchRemovals(t *testing.T) {
	var page EventsPage
	err := json.Unmarshal([]byte(`{"items":[
		{"id":"a","type":"asset.blocked","severity":"high","actor":{"type":"automated","id":null},"facts":[{"key":"asset-name","value":"cat.jpg"},{"key":"flagged-categories","value":["violence"]}]},
		{"id":"r","type":"asset.allowed","severity":"low","actor":{"type":"api-key","id":"key-1"},"facts":[{"key":"note","value":"Fine"}]},
		{"id":"b","type":"asset.content-removed","severity":"low","actor":{"type":"api-key","id":"key-1"},"facts":[{"key":"asset-name","value":"cat.jpg"},{"key":"asset-type","value":"image"},{"key":"batch-id","value":"batch_1"}]}],
		"nextCursor":"c","hasMore":false}`), &page)
	if err != nil {
		t.Fatal(err)
	}
	var automated AssetDecisionFacts
	if err = page.Items[0].Facts.Decode(&automated); err != nil || page.Items[0].Actor.Type != ActorAutomated || page.Items[0].Actor.ID != nil || !reflect.DeepEqual(automated.FlaggedCategories, []Category{CategoryViolence}) || automated.Note != nil {
		t.Fatalf("automated %+v %+v %v", page.Items[0].Actor, automated, err)
	}
	var reviewed AssetDecisionFacts
	if err = page.Items[1].Facts.Decode(&reviewed); err != nil || page.Items[1].Actor.Type != ActorAPIKey || *page.Items[1].Actor.ID != "key-1" || reviewed.FlaggedCategories != nil || *reviewed.Note != "Fine" {
		t.Fatalf("reviewed %+v %+v %v", page.Items[1].Actor, reviewed, err)
	}
	var removed AssetRemovedFacts
	if err = page.Items[2].Facts.Decode(&removed); err != nil || removed.BatchID == nil || *removed.BatchID != "batch_1" || *removed.AssetType != AssetTypeImage {
		t.Fatalf("removed %+v %v", removed, err)
	}
	if fact, ok := page.Items[2].Facts.Get(FactBatchID); !ok || fact.Value != "batch_1" {
		t.Fatalf("FactBatchID %+v", fact)
	}
}

func TestReportPolicySnapshotDecode(t *testing.T) {
	var policy AssetAutomatedModeration
	if err := json.Unmarshal([]byte(`{"categories":{"violence":{"score":0.9,"action":"block","source":{"kind":"allowance","indexes":[1,0]},"settings":{"action":"block","allowances":[],"restrictions":[{"name":"snapshot-rule","when":["violence-graphic","violence-injury"],"unless":["violence-documentary"],"action":"block"}]}}},"explanationComplete":true,"source":"hash-list","flaggedCategories":["violence"],"decision":"purged"}`), &policy); err != nil {
		t.Fatal(err)
	}
	category := policy.Categories["violence"]
	if category.Settings.Action != "block" || category.Settings.Restrictions[0].Name != "snapshot-rule" {
		t.Fatalf("lost category snapshot: %#v", category)
	}
	rule := category.Settings.Restrictions[0]
	if !reflect.DeepEqual(rule.Unless, []Qualifier{"violence-documentary"}) || !reflect.DeepEqual(category.Source.Indexes, []int{1, 0}) {
		t.Fatalf("lost condition snapshot: %#v %#v", rule, category.Source)
	}
	if policy.Decision != ModerationDecisionPurged || *policy.Source != DecisionSourceHashList || !reflect.DeepEqual(policy.FlaggedCategories, []Category{"violence"}) {
		t.Fatalf("lost decision snapshot: %#v", policy)
	}
}

// sameJSON reports whether two models encode alike. Decoded models keep their RawJSON, so a
// model built in a test never equals one decoded from JSON with reflect.DeepEqual.
func sameJSON(a, b any) bool {
	x, errX := json.Marshal(a)
	y, errY := json.Marshal(b)
	return errX == nil && errY == nil && bytes.Equal(x, y)
}

// Printing a model shows its fields, nested models included, not the JSON bytes it keeps, and
// leaves its JSON as decoded.
func TestModelsPrintTheirFieldsNotTheirJSON(t *testing.T) {
	data := []byte(`{"status":"evaluated","qrCodes":[{"value":"https://qr.test/stove","box":{"left":0.1,"top":0.2,"width":0.3,"height":0.4}}],"links":[]}`)
	var detection LinkDetectionResult
	if err := json.Unmarshal(data, &detection); err != nil {
		t.Fatal(err)
	}
	for _, format := range []string{"%+v", "%v", "%s"} {
		for _, value := range []any{detection, &detection, detection.QRCodes} {
			printed := fmt.Sprintf(format, value)
			if strings.Contains(printed, "raw:") || strings.Contains(printed, "responseJSON") || !strings.Contains(printed, "https://qr.test/stove") {
				t.Fatalf("%s printed %s", format, printed)
			}
		}
	}
	if printed := fmt.Sprintf("%+v", detection.QRCodes[0]); printed != "{Value:https://qr.test/stove Box:{Left:0.1 Top:0.2 Width:0.3 Height:0.4}}" {
		t.Fatal(printed)
	}
	if !bytes.Equal(detection.RawJSON(), data) {
		t.Fatalf("raw JSON changed: %s", detection.RawJSON())
	}
}

func TestEventFactsDecodeConnectionEvents(t *testing.T) {
	var page EventsPage
	err := json.Unmarshal([]byte(`{"items":[
		{"id":"a","type":"connection.action-taken","severity":"low","actor":{"type":"system","id":null},"facts":[{"key":"connection-id","value":"cnx_1"},{"key":"platform","value":"discord"},{"key":"connection-name","value":"Example"},{"key":"actions","value":["message-deleted","member-timed-out"]},{"key":"channel-id","value":"11"},{"key":"thread-id","value":null},{"key":"author-id","value":"12"},{"key":"message-url","value":null},{"key":"timed-out-until","value":1767225600000}]},
		{"id":"d","type":"connection.disconnected","severity":"high","actor":{"type":"system","id":null},"facts":[{"key":"connection-id","value":"cnx_1"},{"key":"platform","value":"discord"},{"key":"connection-name","value":"Example"},{"key":"reason","value":"bot-removed"}]}],
		"nextCursor":null,"hasMore":false}`), &page)
	if err != nil {
		t.Fatal(err)
	}
	if page.Items[0].Type != EventConnectionActionTaken || page.Items[1].Type != EventConnectionDisconnected {
		t.Fatalf("types %q %q", page.Items[0].Type, page.Items[1].Type)
	}
	var taken ConnectionActionTakenFacts
	if err = page.Items[0].Facts.Decode(&taken); err != nil || len(taken.Actions) != 2 || taken.Actions[1] != "member-timed-out" || taken.ChannelID != "11" || taken.ThreadID != nil || taken.AuthorID != "12" || taken.TimedOutUntil == nil || *taken.TimedOutUntil != 1767225600000 {
		t.Fatalf("taken %+v %v", taken, err)
	}
	var disconnected ConnectionFacts
	if err = page.Items[1].Facts.Decode(&disconnected); err != nil || disconnected.ConnectionID != "cnx_1" || disconnected.Platform != "discord" || disconnected.Reason != "bot-removed" {
		t.Fatalf("disconnected %+v %v", disconnected, err)
	}
}

func TestDiscussionSignInUpdatePartialMarshal(t *testing.T) {
	onlyEmail, err := json.Marshal(DiscussionSettingsUpdate{SignIn: &DiscussionSignInUpdate{Email: Ptr(false)}})
	if err != nil {
		t.Fatal(err)
	}
	if string(onlyEmail) != `{"signIn":{"email":false}}` {
		t.Fatalf("onlyEmail = %s", onlyEmail)
	}
	onlySSO, err := json.Marshal(DiscussionSettingsUpdate{SignIn: &DiscussionSignInUpdate{SSO: Ptr(false)}})
	if err != nil {
		t.Fatal(err)
	}
	if string(onlySSO) != `{"signIn":{"sso":false}}` {
		t.Fatalf("onlySSO = %s", onlySSO)
	}
}

func TestEventFactsDecodePostCountSequence(t *testing.T) {
	var event Event
	err := json.Unmarshal([]byte(`{"id":"evt_1","projectId":"proj_1","type":"post.created","severity":"low","actor":{"type":"automated","id":null},"facts":[
		{"key":"thread-id","value":"thr_1"},{"key":"thread-key","value":"article-1"},{"key":"thread-namespace","value":"default"},
		{"key":"post-id","value":"post_1"},{"key":"author-id","value":"athr_1"},{"key":"parent-id","value":null},
		{"key":"status","value":"published"},{"key":"post-count","value":4},{"key":"post-count-sequence","value":7},{"key":"attachment-count","value":0}
	],"createdAt":1700000000000}`), &event)
	if err != nil {
		t.Fatal(err)
	}
	var facts PostFacts
	if err = event.Facts.Decode(&facts); err != nil {
		t.Fatal(err)
	}
	if facts.PostCount == nil || *facts.PostCount != 4 || facts.PostCountSequence == nil || *facts.PostCountSequence != 7 {
		t.Fatalf("unexpected post facts: %+v", facts)
	}
	if got := GetEventFact(&event, FactPostCountSequence); got != json.Number("7") {
		t.Fatalf("GetEventFact(FactPostCountSequence) = %#v, want 7", got)
	}
}
