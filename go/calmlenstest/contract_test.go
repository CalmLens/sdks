package calmlenstest

// Replays the shared SDK contract fixtures that need this package (format in
// packages/sdk-contract/README.md): the mock behaviour scenarios and the server SDK surface
// (surface.json's capabilities, errorResponse and retryable errors; its defaults are replayed with
// the client cases). The other fixtures are replayed by the root package's contract tests, all
// read through internal/fixtures. Each fixture case is its own subtest.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"calmlens.com/go/calmlens"
	"calmlens.com/go/calmlens/internal/fixtures"
)

// Every capability a server SDK must offer (testdata/surface.json, packages/sdk-contract/surface.ts)
// exists under its Go name. Client methods are found by reflection; package-level functions,
// constants and types are compile-time references below, keyed by their Go names.
var surfaceFunctions = map[string]any{
	"VerifyWebhookSignature":        calmlens.VerifyWebhookSignature,
	"ParseWebhookEvent":             calmlens.ParseWebhookEvent,
	"SignWebhookPayload":            calmlens.SignWebhookPayload,
	"CreateWebhookHeaders":          calmlens.CreateWebhookHeaders,
	"ToWebhookEventPayload":         calmlens.ToWebhookEventPayload,
	"VerifyWebhookRequest":          calmlens.VerifyWebhookRequest,
	"IsNewerEvent":                  calmlens.IsNewerEvent,
	"GetEventFact":                  calmlens.GetEventFact,
	"GetEventFacts":                 calmlens.GetEventFacts,
	"EventFacts.IsTest":             calmlens.EventFacts.IsTest,
	"calmlenstest.SignClientToken":  SignClientToken,
	"calmlenstest.NewServerClient":  NewServerClient,
	"calmlenstest.NewDecision":      NewDecision,
	"calmlenstest.CreateMockAPIKey": CreateMockAPIKey,
	"calmlenstest.SignAssetURL":     SignAssetURL,
}

// unlistedMethods are exported client methods that aren't API capabilities, with the reason.
var unlistedMethods = map[string]string{
	"String":   "fmt.Stringer, printing the client without its API key",
	"GoString": "fmt.GoStringer, for %#v without the API key",
}

// errorKindSentinels are the errors.Is sentinels of surface.json's errorKinds, by Go name.
var errorKindSentinels = map[string]error{
	"ErrAPI": calmlens.ErrAPI, "ErrBadRequest": calmlens.ErrBadRequest, "ErrAuthentication": calmlens.ErrAuthentication,
	"ErrPermissionDenied": calmlens.ErrPermissionDenied, "ErrNotFound": calmlens.ErrNotFound, "ErrConflict": calmlens.ErrConflict,
	"ErrPayloadTooLarge": calmlens.ErrPayloadTooLarge, "ErrUnprocessableEntity": calmlens.ErrUnprocessableEntity,
	"ErrRateLimit": calmlens.ErrRateLimit, "ErrServer": calmlens.ErrServer, "ErrConnection": calmlens.ErrConnection,
	"ErrTimeout": calmlens.ErrTimeout, "ErrCancelled": calmlens.ErrCancelled, "ErrInvalidArgument": calmlens.ErrInvalidArgument,
	"ErrConfiguration": calmlens.ErrConfiguration, "ErrInvalidResponse": calmlens.ErrInvalidResponse,
	"ErrWebhookVerification": calmlens.ErrWebhookVerification,
}

var surfaceConstants = map[string]string{
	"WebhookDeliveryHeader":          calmlens.WebhookDeliveryHeader,
	"WebhookTimestampHeader":         calmlens.WebhookTimestampHeader,
	"WebhookSignatureHeader":         calmlens.WebhookSignatureHeader,
	"CodeAssetNotFound":              string(calmlens.CodeAssetNotFound),
	"CodeSDKTransportError":          string(calmlens.CodeSDKTransportError),
	"CodeSDKTimeout":                 string(calmlens.CodeSDKTimeout),
	"CodeSDKCancelled":               string(calmlens.CodeSDKCancelled),
	"CodeSDKInvalidResponse":         string(calmlens.CodeSDKInvalidResponse),
	"CodeSDKHTTPError":               string(calmlens.CodeSDKHTTPError),
	"CodeSDKResponseTooLarge":        string(calmlens.CodeSDKResponseTooLarge),
	"CodeSDKInvalidArgument":         string(calmlens.CodeSDKInvalidArgument),
	"CodeSDKInvalidConfig":           string(calmlens.CodeSDKInvalidConfig),
	"CodeSDKInvalidWebhookSignature": string(calmlens.CodeSDKInvalidWebhookSignature),
	"CodeSDKInvalidWebhookPayload":   string(calmlens.CodeSDKInvalidWebhookPayload),
	"ResourceOriginal":               string(calmlens.ResourceOriginal),
	"ResourceRendered":               string(calmlens.ResourceRendered),
	"ResourcePlaceholder":            string(calmlens.ResourcePlaceholder),
	"ResourcePreview":                string(calmlens.ResourcePreview),
	"ResourceHLS":                    string(calmlens.ResourceHLS),
	"ResourceDASH":                   string(calmlens.ResourceDASH),
	"ResourceCaptions":               string(calmlens.ResourceCaptions),
	"ResourceEmbed":                  string(calmlens.ResourceEmbed),
	"ResourceInfo":                   string(calmlens.ResourceInfo),
	"calmlenstest.MockAPIKeyID":      MockAPIKeyID,
}

var surfaceTypes = map[string]reflect.Type{
	"CDNAssetURLOptions":            reflect.TypeOf(calmlens.CDNAssetURLOptions{}),
	"Options":                       reflect.TypeOf(Options{}),
	"calmlenstest.MockServerClient": reflect.TypeOf(&MockServerClient{}),
}

type surfaceCapability struct {
	ID            string
	Kind          string
	Value         string
	Path          string
	Names         struct{ Go string }
	NotApplicable map[string]string
}

type surfaceFixture struct {
	Capabilities []surfaceCapability
	ErrorKinds   []struct {
		ID    string
		Names struct{ Go string }
	}
	ErrorResponse struct {
		Operation string
		Options   map[string]any
		Status    int
		Headers   map[string]string
		Body      json.RawMessage
		Expected  struct {
			Code              string
			Status            int
			RequestID         string `json:"requestId"`
			TraceID           string `json:"traceId"`
			RetryAfterSeconds int
		}
	}
}

type surfaceTransport func(*http.Request) (*http.Response, error)

func (f surfaceTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func surfaceClient(t *testing.T, transport surfaceTransport) *calmlens.ServerClient {
	t.Helper()
	retries := 0
	client, err := calmlens.NewServerClient(calmlens.Options{APIKey: "key", ProjectID: "project-1", MaxRetries: &retries, HTTPClient: &http.Client{Transport: transport}})
	if err != nil {
		t.Fatal(err)
	}
	return client
}

// lookupMethod reports whether value has the method at path, such as "Assets.Create".
func lookupMethod(value reflect.Value, path string) bool {
	parts := strings.Split(path, ".")
	for _, part := range parts[:len(parts)-1] {
		value = reflect.Indirect(value).FieldByName(part)
		if !value.IsValid() {
			return false
		}
	}
	return value.MethodByName(parts[len(parts)-1]).IsValid()
}

// mockOutcome is the moderation status an upload gets from a mock whose option answers blocked.
func mockOutcome(t *testing.T, option string) string {
	t.Helper()
	options := Options{}
	field := reflect.ValueOf(&options).Elem().FieldByName(option)
	blocked := func(ModerationInput) *Decision { return NewDecision(OutcomeBlocked) }
	if !field.IsValid() || field.Type() != reflect.TypeOf(blocked) {
		return ""
	}
	field.Set(reflect.ValueOf(blocked))
	m, err := NewServerClient(options)
	if err != nil {
		t.Fatal(err)
	}
	asset, err := m.Assets.Classify(context.Background(), calmlens.SubmitAssetOptions{Name: "note.txt", Content: &calmlens.Content{Type: "text/plain", PlainText: calmlens.Ptr("hello")}})
	if err != nil {
		t.Fatal(err)
	}
	if decision := asset.Classification.Moderation.Decision; decision != nil {
		return string(*decision)
	}
	return ""
}

// TestRetryableContract replays surface.json's retryable cases: which error codes and HTTP
// statuses every SDK treats as worth repeating.
func TestRetryableContract(t *testing.T) {
	fixture := fixtures.Read[struct {
		Retryable []struct {
			Code      string
			Status    *int
			Retryable bool
			Kind      string
		}
		Capabilities []surfaceCapability
	}](t, "surface.json")
	// SDK codes Go never raises, by the reason surface.json gives.
	notRaised := map[string]string{}
	for _, capability := range fixture.Capabilities {
		if code, ok := strings.CutPrefix(capability.ID, "errors.sdkCode."); ok && capability.NotApplicable["go"] != "" {
			notRaised["sdk/"+code] = capability.NotApplicable["go"]
		}
	}
	if len(fixture.Retryable) == 0 {
		t.Fatal("surface.json has no retryable cases")
	}
	for _, c := range fixture.Retryable {
		status := 0
		if c.Status != nil {
			status = *c.Status
		}
		t.Run(fmt.Sprintf("%s %d", c.Code, status), func(t *testing.T) {
			e := &calmlens.Error{Code: calmlens.ErrorCode(c.Code), Status: status}
			// A code Go never raises has no kind here.
			if _, ok := notRaised[c.Code]; !ok {
				checkErrorKind(t, c.Code, e, c.Kind)
			}
			if got := e.Retryable(); got != c.Retryable {
				t.Fatalf("Retryable() = %v, want %v", got, c.Retryable)
			}
			if got := calmlens.IsRetryable(fmt.Errorf("wrapped: %w", e)); got != c.Retryable {
				t.Fatalf("IsRetryable = %v, want %v", got, c.Retryable)
			}
		})
	}
}

func TestSurface(t *testing.T) {
	surface := fixtures.Read[surfaceFixture](t, "surface.json")
	refuse := func(r *http.Request) (*http.Response, error) { return nil, errors.New("sent " + r.URL.String()) }
	client := surfaceClient(t, refuse)
	spec := surface.ErrorResponse
	failing := surfaceClient(t, func(r *http.Request) (*http.Response, error) {
		header := http.Header{}
		for name, value := range spec.Headers {
			header.Set(name, value)
		}
		return &http.Response{StatusCode: spec.Status, Header: header, Body: io.NopCloser(bytes.NewReader(spec.Body)), Request: r}, nil
	})
	if spec.Operation != "assets.retrieve" {
		t.Fatalf("errorResponse operation %s is not replayed", spec.Operation)
	}
	assetID, _ := spec.Options["assetId"].(string)
	_, apiErr := failing.Assets.Retrieve(context.Background(), calmlens.RetrieveAssetOptions{AssetID: assetID})
	var raised *calmlens.Error
	if !errors.As(apiErr, &raised) {
		t.Fatal("no API error", apiErr)
	}
	wantField := map[string]any{
		"errors.code":       calmlens.ErrorCode(spec.Expected.Code),
		"errors.status":     spec.Expected.Status,
		"errors.requestId":  spec.Expected.RequestID,
		"errors.traceId":    spec.Expected.TraceID,
		"errors.retryAfter": calmlens.Ptr(time.Duration(spec.Expected.RetryAfterSeconds) * time.Second),
	}
	used := map[string]bool{}
	for _, capability := range surface.Capabilities {
		name := capability.Names.Go
		if reason := capability.NotApplicable["go"]; reason != "" {
			t.Run(capability.ID, func(t *testing.T) { t.Skip("not applicable: " + reason) })
			continue
		}
		used[name] = true
		var present bool
		switch capability.Kind {
		case "method":
			present = lookupMethod(reflect.ValueOf(client), name)
		case "function", "mock-client", "mock-function":
			_, present = surfaceFunctions[name]
		case "constant":
			present = surfaceConstants[name] == capability.Value
		case "cdn-resource":
			value, ok := surfaceConstants[name]
			if ok && value == capability.Value {
				url, err := client.CDN.GetAssetURL(calmlens.CDNAssetURLOptions{AssetID: "asset-1", Resource: calmlens.CDNResource(value)})
				present = err == nil && strings.HasSuffix(url, "/asset-1/"+capability.Path)
			}
		case "error-field":
			field := reflect.ValueOf(raised).Elem().FieldByName(name)
			present = field.IsValid() && reflect.DeepEqual(field.Interface(), wantField[capability.ID])
		case "cdn-option":
			typeName, fieldName, _ := strings.Cut(name, ".")
			used[typeName] = true
			if _, ok := surfaceTypes[typeName].FieldByName(fieldName); ok {
				// Each option is checked by the URL it builds.
				switch fieldName {
				case "ViewerClaims":
					url, err := client.CDN.GetAssetURL(calmlens.CDNAssetURLOptions{AssetID: "asset-1", ViewerClaims: &calmlens.ViewerClaims{AgeConfirmed: calmlens.Ptr(true)}})
					present = err == nil && strings.HasSuffix(url, "/asset-1/rendered?viewerClaims=%7B%22ageConfirmed%22%3Atrue%7D")
				case "ExternalID":
					url, err := client.CDN.GetAssetURL(calmlens.CDNAssetURLOptions{ExternalID: "post/1"})
					present = err == nil && strings.HasSuffix(url, "/ext:post%2F1/rendered")
				default:
					t.Fatalf("no check for CDN option %s", name)
				}
			}
		case "mock-option":
			typeName, fieldName, _ := strings.Cut(name, ".")
			used[typeName] = true
			present = mockOutcome(t, fieldName) == OutcomeBlocked
		case "mock-method":
			used["calmlenstest.MockServerClient"] = true
			_, present = surfaceTypes["calmlenstest.MockServerClient"].MethodByName(name)
		default:
			t.Fatalf("unknown capability kind %q", capability.Kind)
		}
		t.Run(capability.ID, func(t *testing.T) {
			if !present {
				t.Errorf("missing %s (%s)", capability.ID, name)
			}
		})
	}
	// Every error kind resolves: the root to *calmlens.Error, the others to sentinels.
	for _, kind := range surface.ErrorKinds {
		name := kind.Names.Go
		if _, sentinel := errorKindSentinels[name]; !sentinel && !(kind.ID == "error" && name == "Error") {
			t.Errorf("missing error kind %s (%s)", kind.ID, name)
		}
		used[name] = true
	}
	// Every exported method on the client and its services is a capability, so the SDK can't keep
	// a method the API dropped.
	named := map[string]bool{}
	for _, capability := range surface.Capabilities {
		named[capability.Names.Go] = true
	}
	methods := func(prefix string, typ reflect.Type) {
		for i := 0; i < typ.NumMethod(); i++ {
			name := prefix + typ.Method(i).Name
			if _, allowed := unlistedMethods[name]; !allowed && !named[name] {
				t.Errorf("%s is exported but no surface.json method capability names it", name)
			}
		}
	}
	methods("", reflect.TypeOf(client))
	services := reflect.ValueOf(client).Elem()
	for i := 0; i < services.NumField(); i++ {
		if field := services.Type().Field(i); field.IsExported() && field.Type.Kind() == reflect.Pointer {
			methods(field.Name+".", field.Type)
		}
	}
	for name := range unlistedMethods {
		if named[name] {
			t.Errorf("unlistedMethods lists %s, which surface.json now names", name)
		}
	}
	// A reference the manifest no longer lists is stale.
	var stale []string
	for _, names := range []map[string]any{surfaceFunctions, toAny(surfaceConstants), toAny(surfaceTypes), toAny(errorKindSentinels)} {
		for name := range names {
			if !used[name] {
				stale = append(stale, name)
			}
		}
	}
	sort.Strings(stale)
	if len(stale) > 0 {
		t.Errorf("references not in surface.json: %v", stale)
	}
}

// TestMockClassificationMatchesSurface checks the generated category and qualifier lists the
// decision builder accepts against surface.json's classification.
func TestMockClassificationMatchesSurface(t *testing.T) {
	surface := fixtures.Read[struct {
		Classification struct {
			Categories []string
			Qualifiers map[string][]string
		}
	}](t, "surface.json")
	if !reflect.DeepEqual(mockCategories, surface.Classification.Categories) {
		t.Errorf("categories %v, want %v", mockCategories, surface.Classification.Categories)
	}
	if !reflect.DeepEqual(mockQualifiers, surface.Classification.Qualifiers) {
		t.Errorf("qualifiers %v, want %v", mockQualifiers, surface.Classification.Qualifiers)
	}
}

func toAny[T any](values map[string]T) map[string]any {
	out := make(map[string]any, len(values))
	for key, value := range values {
		out[key] = value
	}
	return out
}

// ---- Shared mock behaviour scenarios --------------------------------------------------------
// packages/sdk-contract/mockScenarios.ts writes them and every SDK's offline mock replays them.

// decisionSpec is a decision as the builder makes it: a status, or a status with Flag,
// NotEvaluated, Region, PendingReview, WithOCR, WithLinkDetection, WithPersonDetection and
// WithFaceDetection calls.
type decisionSpec struct {
	Status string
	Flags  []struct {
		Category   string
		Score      float64
		Qualifiers map[string]float64
	}
	NotEvaluated []string
	Regions      []struct {
		Region   string
		Status   string
		Rule     string
		Category *string
	}
	PendingReview *struct {
		Reason              string
		UncertainCategories []string
	}
	OCR *struct {
		Text        *string
		TextRegions []calmlens.TextRegion
	} `json:"ocr"`
	LinkDetection *struct {
		QRCodes []calmlens.DetectedQRCode `json:"qrCodes"`
		Links   []calmlens.DetectedLink
	}
	PersonDetection *struct{ People []calmlens.DetectedPerson }
	FaceDetection   *struct{ Faces []calmlens.DetectedFace }
}

func (spec *decisionSpec) UnmarshalJSON(data []byte) error {
	if json.Unmarshal(data, &spec.Status) == nil {
		return nil
	}
	type plain decisionSpec
	return json.Unmarshal(data, (*plain)(spec))
}

func decodeSpec(t *testing.T, value any) decisionSpec {
	t.Helper()
	data, _ := json.Marshal(value)
	var spec decisionSpec
	if err := json.Unmarshal(data, &spec); err != nil {
		t.Fatalf("decode decision %s: %v", data, err)
	}
	return spec
}

// build makes the spec with the decision builder, in the order the fixture lists its calls.
func (spec decisionSpec) build() *Decision {
	decision := NewDecision(spec.Status)
	for _, flag := range spec.Flags {
		decision.Flag(flag.Category, flag.Score, flag.Qualifiers)
	}
	for _, category := range spec.NotEvaluated {
		decision.NotEvaluated(category)
	}
	for _, region := range spec.Regions {
		if region.Category != nil {
			decision.Region(region.Region, region.Status, region.Rule, *region.Category)
		} else {
			decision.Region(region.Region, region.Status, region.Rule)
		}
	}
	if review := spec.PendingReview; review != nil {
		decision.PendingReview(review.Reason, review.UncertainCategories...)
	}
	if ocr := spec.OCR; ocr != nil {
		text := ""
		if ocr.Text != nil {
			text = *ocr.Text
		}
		decision.WithOCR(text, ocr.TextRegions...)
	}
	if links := spec.LinkDetection; links != nil {
		decision.WithLinkDetection(links.QRCodes, links.Links)
	}
	if people := spec.PersonDetection; people != nil {
		decision.WithPersonDetection(people.People...)
	}
	if faces := spec.FaceDetection; faces != nil {
		decision.WithFaceDetection(faces.Faces...)
	}
	return decision
}

type mockScenario struct {
	Name string
	// UntypedArgs, when set, says why the scenario's arguments can't be held by typed options:
	// Go skips it.
	UntypedArgs string `json:"untypedArgs"`
	Mock        struct {
		Moderate *struct {
			Queued   *decisionSpec
			Analyzed *decisionSpec
			ByName   map[string]decisionSpec `json:"byName"`
		}
		APIKeyGrants []Grant `json:"apiKeyGrants"`
		MaxRetries   *int    `json:"maxRetries"`
		// DefaultProject builds the mock without a project ID, so it uses its default.
		DefaultProject bool `json:"defaultProject"`
		// CompleteProcessing is Options.CompleteProcessing.
		CompleteProcessing bool `json:"completeProcessing"`
	}
	Steps []struct {
		Operation string
		Args      json.RawMessage
		// RequestOptions are the call's request options, with the JavaScript names.
		RequestOptions map[string]any `json:"requestOptions"`
		Save           string
		Repeat         int
		Expect         struct {
			Result     map[string]any
			SameAs     string
			HTTPStatus *int `json:"httpStatus"`
			Error      *struct {
				Code       string
				Message    *string
				Status     *int
				Kind       string
				Details    map[string]any
				RetryAfter *int `json:"retryAfter"`
			}
			CDN *struct {
				Status           int
				Code             *string
				Body             *string
				BodyPrefixBase64 *string
				Headers          map[string]any
				HeadersPresent   []string
			} `json:"cdn"`
		}
	}
}

// at follows a dotted path: numeric segments index arrays, "length" is an array's length.
// matchesFields reports whether got equals want, comparing only the fields want lists in each
// object, at any depth; lists must have the same length.
func matchesFields(got, want any) bool {
	switch want := want.(type) {
	case map[string]any:
		object, ok := got.(map[string]any)
		if !ok {
			return false
		}
		for key, value := range want {
			if field, present := object[key]; !present || !matchesFields(field, value) {
				return false
			}
		}
		return true
	case []any:
		list, ok := got.([]any)
		if !ok || len(list) != len(want) {
			return false
		}
		for i := range want {
			if !matchesFields(list[i], want[i]) {
				return false
			}
		}
		return true
	}
	return reflect.DeepEqual(got, want)
}

func at(value any, path string) any {
	if path == "" {
		return value
	}
	for _, segment := range strings.Split(path, ".") {
		switch current := value.(type) {
		case []any:
			if segment == "length" {
				value = float64(len(current))
				continue
			}
			index, err := strconv.Atoi(segment)
			if err != nil || index >= len(current) {
				return nil
			}
			value = current[index]
		case map[string]any:
			value = current[segment]
		default:
			return nil
		}
	}
	return value
}

func marker(value any, key string) (any, bool) {
	object, ok := value.(map[string]any)
	if !ok {
		return nil, false
	}
	inner, ok := object[key]
	return inner, ok
}

// resolve replaces $ref, $concat, $withoutSuffix and $base64Repeat markers.
func resolve(value any, saved map[string]any) any {
	if path, ok := marker(value, "$ref"); ok {
		name, rest, _ := strings.Cut(path.(string), ".")
		return at(saved[name], rest)
	}
	if parts, ok := marker(value, "$concat"); ok {
		var out strings.Builder
		for _, part := range parts.([]any) {
			fmt.Fprint(&out, resolve(part, saved))
		}
		return out.String()
	}
	if spec, ok := marker(value, "$withoutSuffix"); ok {
		cut := spec.(map[string]any)
		return strings.TrimSuffix(fmt.Sprint(resolve(cut["value"], saved)), cut["suffix"].(string))
	}
	if spec, ok := marker(value, "$base64Repeat"); ok {
		repeat := spec.(map[string]any)
		return base64.StdEncoding.EncodeToString([]byte(strings.Repeat(repeat["text"].(string), int(repeat["count"].(float64)))))
	}
	switch current := value.(type) {
	case []any:
		out := make([]any, len(current))
		for i, item := range current {
			out[i] = resolve(item, saved)
		}
		return out
	case map[string]any:
		out := map[string]any{}
		for key, item := range current {
			out[key] = resolve(item, saved)
		}
		return out
	}
	return value
}

// normalize turns a typed result into plain JSON values with the API's field names. Assets and
// events are their Raw JSON.
func normalize(t *testing.T, value any) any {
	t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err = json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	switch typed := value.(type) {
	case *calmlens.Asset:
		return normalize(t, typed.RawJSON())
	case []calmlens.Asset:
		items := []any{}
		for _, asset := range typed {
			items = append(items, normalize(t, asset.RawJSON()))
		}
		return items
	case *calmlens.AssetPage:
		out.(map[string]any)["items"] = normalize(t, typed.Items)
	case *calmlens.AssetSearchResponse:
		for i, item := range typed.Items {
			out.(map[string]any)["items"].([]any)[i].(map[string]any)["asset"] = normalize(t, item.Asset.RawJSON())
		}
	case *calmlens.EventsPage:
		events := []any{}
		for _, event := range typed.Items {
			events = append(events, normalize(t, event.RawJSON()))
		}
		out.(map[string]any)["items"] = events
	case []calmlens.EventsPage:
		pages := []any{}
		for i := range typed {
			pages = append(pages, normalize(t, &typed[i]))
		}
		return pages
	}
	return out
}

func decode[T any](t *testing.T, args map[string]any) T {
	t.Helper()
	data, _ := json.Marshal(args)
	var v T
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatalf("decode %s into %T: %v", data, v, err)
	}
	// A step's requestOptions are the call's Params.
	if stepParams != nil {
		if field := reflect.ValueOf(&v).Elem().FieldByName("Params"); field.IsValid() && field.Type() == reflect.TypeFor[calmlens.Params]() {
			field.Set(reflect.ValueOf(*stepParams))
			stepParamsUsed = true
		}
	}
	return v
}

// stepParams are the Params of the step being run, which decode gives the options it decodes;
// stepParamsUsed records that a call took them.
var (
	stepParams     *calmlens.Params
	stepParamsUsed bool
)

// scenarioParams turns a step's requestOptions (JavaScript names) into Params.
func scenarioParams(t *testing.T, options map[string]any) *calmlens.Params {
	t.Helper()
	if options == nil {
		return nil
	}
	params := &calmlens.Params{}
	for key, value := range options {
		switch key {
		case "idempotencyKey":
			params.IdempotencyKey = value.(string)
		default:
			t.Fatalf("unknown request option %s", key)
		}
	}
	return params
}

// failure is the RequestFailure of a mock.failNext or mock.failRequests step.
func failure(args map[string]any) RequestFailure {
	failure := RequestFailure{Code: calmlens.ErrorCode(args["failure"].(string))}
	failure.Operation, _ = args["operation"].(string)
	failure.Details, _ = args["details"].(map[string]any)
	if seconds, ok := args["retryAfter"].(float64); ok {
		failure.RetryAfter = calmlens.Ptr(time.Duration(seconds) * time.Second)
	}
	if times, ok := args["times"].(float64); ok {
		failure.Times = int(times)
		// Times is an int whose zero fails one request, so the scenarios' refused counts (0 and
		// 1.5) are sent as a count Go can hold and the mock refuses.
		if times != float64(int(times)) || times < 1 {
			failure.Times = -1
		}
	}
	return failure
}

// content decodes a scenario's content or part object.
func content(t *testing.T, value any) *calmlens.Content {
	t.Helper()
	object, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	result := &calmlens.Content{}
	result.Type, _ = object["type"].(string)
	if text, ok := object["plainText"].(string); ok {
		result.PlainText = &text
	}
	if text, ok := object["base64"].(string); ok {
		result.Base64 = &text
	}
	if part, ok := object["partNumber"].(float64); ok {
		result.PartNumber = int(part)
	}
	result.IsFinal, _ = object["isFinal"].(bool)
	return result
}

func without(args map[string]any, keys ...string) map[string]any {
	out := map[string]any{}
	for key, value := range args {
		out[key] = value
	}
	for _, key := range keys {
		delete(out, key)
	}
	return out
}

func submit(t *testing.T, args map[string]any) calmlens.SubmitAssetOptions {
	t.Helper()
	options := decode[calmlens.SubmitAssetOptions](t, without(args, "content", "part"))
	options.Content, options.Part = content(t, args["content"]), content(t, args["part"])
	options.IdempotencyKey, _ = args["idempotencyKey"].(string)
	return options
}

// inexpressible names a step whose arguments Go's types cannot express: an int option of 0
// means "use the default", so the request carries no value for the API to refuse.
func inexpressible(t *testing.T, operation string, args map[string]any) string {
	t.Helper()
	for _, key := range []string{"pageSize"} {
		if value, ok := args[key]; ok && value == float64(0) {
			return fmt.Sprintf("%s's %s of 0 means the default in Go", operation, key)
		}
	}
	return ""
}

func runStep(t *testing.T, ctx context.Context, m *MockServerClient, operation string, args map[string]any, moderateCalls []map[string]any) (any, error) {
	t.Helper()
	var result any
	var err error
	switch operation {
	case "mock.completeProcessing":
		var decision *Decision
		if spec, ok := args["decision"]; ok {
			decision = decodeSpec(t, spec).build()
		}
		result, err = m.CompleteProcessing(args["assetId"].(string), decision)
	case "mock.moderateCalls":
		return normalize(t, moderateCalls), nil
	case "mock.buildDecision":
		return nil, decodeSpec(t, args).build().Err()
	case "mock.requests":
		requests := []map[string]any{}
		for _, request := range m.Requests() {
			query := map[string]string{}
			for key, values := range request.Query {
				query[key] = values[0]
			}
			var status any
			if request.Status != nil {
				status = *request.Status
			}
			requests = append(requests, map[string]any{"method": request.Method, "path": request.Path, "query": query, "status": status})
		}
		return normalize(t, requests), nil
	case "mock.clearRequests":
		m.ClearRequests()
		return nil, nil
	case "mock.decide":
		result, err = m.Decide(args["assetId"].(string), args["outcome"].(string))
	case "mock.enqueueEvent":
		// Like the other SDKs' mocks, it takes the asset's ID and gives the event a resource of
		// kind asset, or none without one.
		input := decode[calmlens.Event](t, args)
		if assetID, _ := args["assetId"].(string); assetID != "" {
			input.Resource = &calmlens.EventResource{Kind: calmlens.EventResourceKindAsset, ID: assetID}
		}
		event := m.EnqueueEvent(input)[0]
		result = &event
	case "mock.grant":
		data, _ := json.Marshal(args["grants"])
		var grants []Grant
		if err := json.Unmarshal(data, &grants); err != nil {
			t.Fatal(err)
		}
		m.SetAPIKeyGrants(grants)
		return nil, nil
	case "mock.failNext":
		return nil, m.FailNextRequest(failure(args))
	case "mock.failRequests":
		return nil, m.FailRequests(failure(args))
	case "mock.clearFailures":
		m.ClearFailures()
		return nil, nil
	case "mock.serveUrl":
		served := args["content"].(map[string]any)
		data, decodeErr := base64.StdEncoding.DecodeString(served["base64"].(string))
		if decodeErr != nil {
			t.Fatal(decodeErr)
		}
		return nil, m.ServeURL(args["url"].(string), data, served["type"].(string))
	case "mock.receiveUploaderUpload":
		served := args["content"].(map[string]any)
		data, decodeErr := base64.StdEncoding.DecodeString(served["base64"].(string))
		if decodeErr != nil {
			t.Fatal(decodeErr)
		}
		result, err = m.ReceiveUploaderUpload(ctx, UploaderUpload{
			UploaderID: args["uploaderId"].(string), Name: args["name"].(string),
			ContentType: served["type"].(string), Bytes: data, Queue: args["wait"] == false,
		})
	case "assets.create":
		result, err = m.Assets.Create(ctx, submit(t, args))
	case "assets.classify":
		result, err = m.Assets.Classify(ctx, submit(t, args))
	case "text.classify":
		result, err = m.Text.Classify(ctx, decode[calmlens.ClassifyTextOptions](t, args))
	case "assets.retrieve":
		result, err = m.Assets.Retrieve(ctx, decode[calmlens.RetrieveAssetOptions](t, args))
	case "assets.retrieveByExternalId":
		result, err = m.Assets.RetrieveByExternalID(ctx, decode[calmlens.RetrieveAssetByExternalIDOptions](t, args))
	case "assets.update":
		result, err = m.Assets.Update(ctx, decode[calmlens.UpdateAssetOptions](t, args))
	case "assets.move":
		result, err = m.Assets.Move(ctx, decode[calmlens.MoveAssetOptions](t, args))
	case "assets.list":
		result, err = m.Assets.List(ctx, decode[calmlens.ListAssetsOptions](t, args))
	case "assets.listChildren":
		result, err = m.Assets.ListChildren(ctx, decode[calmlens.ListAssetChildrenOptions](t, args))
	case "assets.listVersions":
		result, err = m.Assets.ListVersions(ctx, decode[calmlens.ListAssetVersionsOptions](t, args))
	case "assets.findSimilar":
		result, err = m.Assets.FindSimilar(ctx, decode[calmlens.FindSimilarAssetsOptions](t, args))
	case "assets.listTimeline":
		result, err = m.Assets.ListTimeline(ctx, decode[calmlens.ListAssetTimelineOptions](t, args))
	case "assets.search":
		result, err = m.Assets.Search(ctx, decode[calmlens.SearchAssetsOptions](t, args))
	case "assets.uploadPart":
		options := decode[calmlens.UploadAssetPartOptions](t, without(args, "part"))
		if part := content(t, args["part"]); part != nil {
			options.Part = *part
		}
		result, err = m.Assets.UploadPart(ctx, options)
	case "cdn.signAssetUrl":
		result, err = m.CDN.SignAssetURL(decode[calmlens.SignAssetURLOptions](t, args))
	case "cdn.getAssetUrl":
		result, err = m.CDN.GetAssetURL(decode[calmlens.CDNAssetURLOptions](t, args))
	case "cdn.getAssetInfo":
		options := calmlens.GetAssetInfoOptions{}
		if claims, ok := args["viewerClaims"]; ok {
			options.ViewerClaims = calmlens.Ptr(decode[calmlens.ViewerClaims](t, claims.(map[string]any)))
		}
		result, err = m.CDN.GetAssetInfo(ctx, args["url"].(string), options)
	case "assets.classifyFeatures":
		result, err = m.Assets.ClassifyFeatures(ctx, decode[calmlens.ClassifyFeaturesOptions](t, args))
	case "assets.retry":
		result, err = m.Assets.Retry(ctx, decode[calmlens.AssetIDOptions](t, args))
	case "assets.completeBundle":
		result, err = m.Assets.CompleteBundle(ctx, decode[calmlens.AssetIDOptions](t, args))
	case "assets.createBundle":
		options := decode[calmlens.CreateBundleOptions](t, without(args, "subAssets"))
		options.IdempotencyKey, _ = args["idempotencyKey"].(string)
		subAssets, _ := args["subAssets"].([]any)
		for _, value := range subAssets {
			fields := value.(map[string]any)
			subAsset := decode[calmlens.BundleSubAsset](t, without(fields, "content"))
			subAsset.Content = content(t, fields["content"])
			options.SubAssets = append(options.SubAssets, subAsset)
		}
		result, err = m.Assets.CreateBundle(ctx, options)
	case "assets.decide":
		options := decode[calmlens.DecideAssetOptions](t, args)
		options.AssetID, _ = args["assetId"].(string)
		result, err = m.Assets.Decide(ctx, options)
	case "assets.requestReview":
		options := decode[calmlens.RequestAssetReviewOptions](t, args)
		options.AssetID, _ = args["assetId"].(string)
		result, err = m.Assets.RequestReview(ctx, options)
	case "assets.removeContent":
		result, err = m.Assets.RemoveContent(ctx, decode[calmlens.AssetIDOptions](t, args))
	case "assets.delete":
		result, err = m.Assets.Delete(ctx, decode[calmlens.DeleteAssetOptions](t, args))
	case "assets.restore":
		result, err = m.Assets.Restore(ctx, decode[calmlens.AssetIDOptions](t, args))
	case "assets.rollback":
		result, err = m.Assets.Rollback(ctx, decode[calmlens.AssetIDOptions](t, args))
	case "assets.batch":
		result, err = m.Assets.Batch(ctx, decode[calmlens.BatchAssetsOptions](t, args))
	case "assets.waitForDecision":
		options := calmlens.WaitForDecisionOptions{AssetID: args["assetId"].(string)}
		if ms, ok := args["timeoutMs"].(float64); ok {
			options.Timeout = calmlens.Ptr(time.Duration(ms) * time.Millisecond)
		}
		result, err = m.Assets.WaitForDecision(ctx, options)
	case "assets.iterate", "assets.iterateChildren", "assets.iterateVersions":
		var it *calmlens.AssetIterator
		switch operation {
		case "assets.iterate":
			it = m.Assets.ListAll(decode[calmlens.ListAssetsOptions](t, args))
		case "assets.iterateChildren":
			it = m.Assets.ListChildrenAll(decode[calmlens.ListAssetChildrenOptions](t, args))
		default:
			it = m.Assets.ListVersionsAll(decode[calmlens.ListAssetVersionsOptions](t, args))
		}
		result, err = collect(ctx, &it.Iterator)
	case "assets.iterateTimeline":
		result, err = collect(ctx, m.Assets.ListTimelineAll(decode[calmlens.ListAssetTimelineOptions](t, args)))
	case "folders.iterate":
		result, err = collect(ctx, m.Folders.ListAll(decode[calmlens.ListFoldersOptions](t, args)))
	case "hashLists.iterate":
		result, err = collect(ctx, m.HashLists.ListAll(decode[calmlens.ListHashListsOptions](t, args)))
	case "hashLists.iterateEntries":
		result, err = collect(ctx, m.HashLists.ListEntriesAll(decode[calmlens.ListHashListEntriesOptions](t, args)))
	case "events.list":
		result, err = m.Events.List(ctx, decode[calmlens.ListEventsOptions](t, args))
	case "events.retrieveAsset":
		// The event is the helper's only argument, not an options object.
		event := decode[calmlens.Event](t, args["event"].(map[string]any))
		var asset *calmlens.Asset
		if asset, err = m.Events.RetrieveAsset(ctx, &event); asset != nil {
			result = asset
		}
	case "events.pages":
		it := m.Events.ListAll(decode[calmlens.ListEventsOptions](t, args))
		pages := []calmlens.EventsPage{}
		for it.NextPage(ctx) {
			pages = append(pages, *it.Page())
		}
		result, err = pages, it.Err()
	case "folders.list":
		result, err = m.Folders.List(ctx, decode[calmlens.ListFoldersOptions](t, args))
	case "folders.create":
		result, err = m.Folders.Create(ctx, decode[calmlens.CreateFolderOptions](t, args))
	case "folders.retrieve":
		result, err = m.Folders.Retrieve(ctx, decode[calmlens.FolderIDOptions](t, args))
	case "folders.update":
		options := decode[calmlens.UpdateFolderOptions](t, args)
		options.FolderID, _ = args["folderId"].(string)
		result, err = m.Folders.Update(ctx, options)
	case "folders.move":
		result, err = m.Folders.Move(ctx, decode[calmlens.MoveFolderOptions](t, args))
	case "folders.delete":
		err = m.Folders.Delete(ctx, decode[calmlens.FolderIDOptions](t, args))
	case "authors.list":
		result, err = m.Authors.List(ctx, decode[calmlens.ListAuthorsOptions](t, args))
	case "authors.retrieve":
		result, err = m.Authors.Retrieve(ctx, decode[calmlens.AuthorIDOptions](t, args))
	case "authors.update":
		result, err = m.Authors.Update(ctx, decode[calmlens.UpdateAuthorOptions](t, args))
	case "authors.delete":
		err = m.Authors.Delete(ctx, decode[calmlens.AuthorIDOptions](t, args))
	case "authors.listSignals":
		result, err = m.Authors.ListSignals(ctx, decode[calmlens.ListAuthorSignalsOptions](t, args))
	case "authors.export":
		result, err = m.Authors.Export(ctx, decode[calmlens.AuthorIDOptions](t, args))
	case "authors.deleteAvatar":
		result, err = m.Authors.DeleteAvatar(ctx, decode[calmlens.AuthorIDOptions](t, args))
	case "authors.updateProfile":
		result, err = m.Authors.UpdateProfile(ctx, decode[calmlens.UpdateAuthorProfileOptions](t, args))
	case "authors.endSessions":
		err = m.Authors.EndSessions(ctx, decode[calmlens.AuthorIDOptions](t, args))
	case "domains.list":
		result, err = m.Domains.List(ctx, decode[calmlens.ListDomainsOptions](t, args))
	case "domains.iterate":
		result, err = collect(ctx, m.Domains.ListAll(decode[calmlens.ListDomainsOptions](t, args)))
	case "domains.create":
		result, err = m.Domains.Create(ctx, decode[calmlens.CreateDomainOptions](t, args))
	case "domains.retrieve":
		result, err = m.Domains.Retrieve(ctx, decode[calmlens.DomainIDOptions](t, args))
	case "domains.update":
		result, err = m.Domains.Update(ctx, decode[calmlens.UpdateDomainOptions](t, args))
	case "domains.delete":
		err = m.Domains.Delete(ctx, decode[calmlens.DomainIDOptions](t, args))
	case "sharedPages.list":
		result, err = m.SharedPages.List(ctx, decode[calmlens.ListSharedPagesOptions](t, args))
	case "sharedPages.iterate":
		result, err = collect(ctx, m.SharedPages.ListAll(decode[calmlens.ListSharedPagesOptions](t, args)))
	case "sharedPages.create":
		result, err = m.SharedPages.Create(ctx, decode[calmlens.CreateSharedPageOptions](t, args))
	case "sharedPages.retrieve":
		result, err = m.SharedPages.Retrieve(ctx, decode[calmlens.SharedPageIDOptions](t, args))
	case "sharedPages.update":
		result, err = m.SharedPages.Update(ctx, decode[calmlens.UpdateSharedPageOptions](t, args))
	case "sharedPages.delete":
		err = m.SharedPages.Delete(ctx, decode[calmlens.SharedPageIDOptions](t, args))
	case "discussions.import":
		result, err = m.Discussions.Import(ctx, decode[calmlens.ImportDiscussionsOptions](t, args))
	case "threads.list":
		result, err = m.Threads.List(ctx, decode[calmlens.ListThreadsOptions](t, args))
	case "threads.iterate":
		result, err = collect(ctx, m.Threads.ListAll(decode[calmlens.ListThreadsOptions](t, args)))
	case "threads.create":
		result, err = m.Threads.Create(ctx, decode[calmlens.CreateThreadOptions](t, args))
	case "threads.retrieve":
		result, err = m.Threads.Retrieve(ctx, decode[calmlens.ThreadIDOptions](t, args))
	case "threads.update":
		result, err = m.Threads.Update(ctx, decode[calmlens.UpdateThreadOptions](t, args))
	case "threads.delete":
		err = m.Threads.Delete(ctx, decode[calmlens.ThreadIDOptions](t, args))
	case "posts.list":
		result, err = m.Posts.List(ctx, decode[calmlens.ListPostsOptions](t, args))
	case "posts.iterate":
		result, err = collect(ctx, m.Posts.ListAll(decode[calmlens.ListPostsOptions](t, args)))
	case "posts.retrieve":
		result, err = m.Posts.Retrieve(ctx, decode[calmlens.PostIDOptions](t, args))
	case "posts.update":
		result, err = m.Posts.Update(ctx, decode[calmlens.UpdatePostOptions](t, args))
	case "posts.decide":
		options := decode[calmlens.DecidePostOptions](t, args)
		options.PostID, _ = args["postId"].(string)
		result, err = m.Posts.Decide(ctx, options)
	case "hashLists.list":
		result, err = m.HashLists.List(ctx, decode[calmlens.ListHashListsOptions](t, args))
	case "hashLists.retrieve":
		result, err = m.HashLists.Retrieve(ctx, decode[calmlens.HashListIDOptions](t, args))
	case "hashLists.create":
		result, err = m.HashLists.Create(ctx, decode[calmlens.CreateHashListOptions](t, args))
	case "hashLists.update":
		result, err = m.HashLists.Update(ctx, decode[calmlens.UpdateHashListOptions](t, args))
	case "hashLists.delete":
		err = m.HashLists.Delete(ctx, decode[calmlens.HashListIDOptions](t, args))
	case "hashLists.listEntries":
		result, err = m.HashLists.ListEntries(ctx, decode[calmlens.ListHashListEntriesOptions](t, args))
	case "hashLists.addEntry":
		result, err = m.HashLists.AddEntry(ctx, decode[calmlens.AddHashListEntryOptions](t, args))
	case "hashLists.removeEntry":
		err = m.HashLists.RemoveEntry(ctx, decode[calmlens.HashListEntryIDOptions](t, args))
	case "policies.list":
		result, err = m.Policies.List(ctx, decode[calmlens.ListPoliciesOptions](t, args))
	case "policies.iterate":
		result, err = collect(ctx, m.Policies.ListAll(decode[calmlens.ListPoliciesOptions](t, args)))
	case "policies.retrieveAssigned":
		result, err = m.Policies.RetrieveAssigned(ctx, calmlens.RetrieveAssignedPolicyOptions{})
	case "policies.retrieve":
		result, err = m.Policies.Retrieve(ctx, decode[calmlens.PolicyIDOptions](t, args))
	case "policies.create":
		result, err = m.Policies.Create(ctx, decode[calmlens.CreatePolicyOptions](t, args))
	case "policies.update":
		result, err = m.Policies.Update(ctx, decode[calmlens.UpdatePolicyOptions](t, args))
	case "policies.reset":
		result, err = m.Policies.Reset(ctx, decode[calmlens.ResetPolicyOptions](t, args))
	case "policies.upgrade":
		result, err = m.Policies.Upgrade(ctx, decode[calmlens.UpgradePolicyOptions](t, args))
	case "policies.setAutomaticUpdates":
		result, err = m.Policies.SetAutomaticUpdates(ctx, decode[calmlens.SetPolicyAutomaticUpdatesOptions](t, args))
	case "policies.delete":
		err = m.Policies.Delete(ctx, decode[calmlens.PolicyIDOptions](t, args))
	case "policies.assign":
		result, err = m.Policies.Assign(ctx, decode[calmlens.AssignPolicyOptions](t, args))
	case "lenses.list":
		result, err = m.Lenses.List(ctx, decode[calmlens.ListLensesOptions](t, args))
	case "lenses.iterate":
		result, err = collect(ctx, m.Lenses.ListAll(decode[calmlens.ListLensesOptions](t, args)))
	case "lenses.create":
		result, err = m.Lenses.Create(ctx, decode[calmlens.CreateLensOptions](t, args))
	case "lenses.retrieve":
		result, err = m.Lenses.Retrieve(ctx, decode[calmlens.LensIDOptions](t, args))
	case "lenses.update":
		result, err = m.Lenses.Update(ctx, decode[calmlens.UpdateLensOptions](t, args))
	case "lenses.delete":
		err = m.Lenses.Delete(ctx, decode[calmlens.LensIDOptions](t, args))
	case "uploaders.list":
		result, err = m.Uploaders.List(ctx, decode[calmlens.ListUploadersOptions](t, args))
	case "uploaders.iterate":
		result, err = collect(ctx, m.Uploaders.ListAll(decode[calmlens.ListUploadersOptions](t, args)))
	case "uploaders.retrieve":
		result, err = m.Uploaders.Retrieve(ctx, decode[calmlens.UploaderIDOptions](t, args))
	case "uploaders.create":
		result, err = m.Uploaders.Create(ctx, decode[calmlens.CreateUploaderOptions](t, args))
	case "uploaders.update":
		result, err = m.Uploaders.Update(ctx, decode[calmlens.UpdateUploaderOptions](t, args))
	case "uploaders.ensure":
		result, err = m.Uploaders.Ensure(ctx, decode[calmlens.EnsureUploadersOptions](t, args))
	case "uploaders.delete":
		err = m.Uploaders.Delete(ctx, decode[calmlens.UploaderIDOptions](t, args))
	case "projects.retrieveSettings":
		result, err = m.Projects.RetrieveSettings(ctx, calmlens.RetrieveProjectSettingsOptions{})
	case "projects.retrieveUsage":
		result, err = m.Projects.RetrieveUsage(ctx, decode[calmlens.RetrieveProjectUsageOptions](t, args))
	case "projects.replaceSettings":
		result, err = m.Projects.ReplaceSettings(ctx, decode[calmlens.ReplaceProjectSettingsOptions](t, args))
	case "projects.updateSettings":
		result, err = m.Projects.UpdateSettings(ctx, decode[calmlens.UpdateProjectSettingsOptions](t, args))
	case "metadataFields.list":
		result, err = m.MetadataFields.List(ctx, calmlens.ListMetadataFieldsOptions{})
	case "metadataFields.retrieve":
		result, err = m.MetadataFields.Retrieve(ctx, decode[calmlens.MetadataFieldIDOptions](t, args))
	case "metadataFields.create":
		result, err = m.MetadataFields.Create(ctx, decode[calmlens.CreateMetadataFieldOptions](t, args))
	case "metadataFields.update":
		result, err = m.MetadataFields.Update(ctx, decode[calmlens.UpdateMetadataFieldOptions](t, args))
	case "metadataFields.ensure":
		result, err = m.MetadataFields.Ensure(ctx, decode[calmlens.EnsureMetadataFieldsOptions](t, args))
	case "metadataFields.delete":
		err = m.MetadataFields.Delete(ctx, decode[calmlens.DeleteMetadataFieldOptions](t, args))
	case "lenses.ensure":
		result, err = m.Lenses.Ensure(ctx, decode[calmlens.EnsureLensesOptions](t, args))
	default:
		t.Fatalf("unhandled operation %s", operation)
	}
	if err != nil {
		return nil, err
	}
	if result == nil || reflect.ValueOf(result).Kind() == reflect.Pointer && reflect.ValueOf(result).IsNil() {
		return nil, nil
	}
	return normalize(t, result), nil
}

// collect gathers every item an iterator yields.
func collect[T any](ctx context.Context, it *calmlens.Iterator[T]) ([]T, error) {
	items := []T{}
	for it.Next(ctx) {
		items = append(items, it.Item())
	}
	return items, it.Err()
}

// served is what a cdn.serve or mock.fetchCdn step returns.
type served struct {
	status int
	header http.Header
	body   []byte
}

func checkCDN(t *testing.T, label string, got served, want *struct {
	Status           int
	Code             *string
	Body             *string
	BodyPrefixBase64 *string
	Headers          map[string]any
	HeadersPresent   []string
}, saved map[string]any) {
	t.Helper()
	if got.status != want.Status {
		t.Fatalf("%s: status %d, want %d (%s)", label, got.status, want.Status, got.body)
	}
	if want.Code != nil {
		var errorBody struct{ Code string }
		_ = json.Unmarshal(got.body, &errorBody)
		if !strings.HasPrefix(got.header.Get("Content-Type"), "application/json") || errorBody.Code != *want.Code {
			t.Fatalf("%s: code %q, want %q", label, errorBody.Code, *want.Code)
		}
	}
	if want.Body != nil && string(got.body) != *want.Body {
		t.Fatalf("%s: body %q, want %q", label, got.body, *want.Body)
	}
	if want.BodyPrefixBase64 != nil {
		prefix, _ := base64.StdEncoding.DecodeString(*want.BodyPrefixBase64)
		if !bytes.HasPrefix(got.body, prefix) {
			t.Fatalf("%s: body starts %x, want %x", label, got.body[:min(len(got.body), len(prefix))], prefix)
		}
	}
	for name, value := range want.Headers {
		// Header names are case-insensitive: http.Header.Get canonicalizes them.
		if expected := resolve(value, saved); got.header.Get(name) != expected {
			t.Fatalf("%s: header %s is %q, want %q", label, name, got.header.Get(name), expected)
		}
	}
	for _, name := range want.HeadersPresent {
		if len(got.header.Values(name)) == 0 {
			t.Fatalf("%s: no %s header", label, name)
		}
	}
}

func TestSharedMockScenarios(t *testing.T) {
	fixture := fixtures.Read[struct{ Scenarios []mockScenario }](t, "mock-scenarios.json")
	for _, scenario := range fixture.Scenarios {
		t.Run(scenario.Name, func(t *testing.T) {
			if scenario.UntypedArgs != "" {
				t.Skip(scenario.UntypedArgs)
			}
			options := Options{APIKey: CreateMockAPIKey(scenario.Mock.APIKeyGrants), MaxRetries: scenario.Mock.MaxRetries, CompleteProcessing: scenario.Mock.CompleteProcessing}
			if !scenario.Mock.DefaultProject {
				options.ProjectID = "project-1"
			}
			// Records what Moderate was given, and answers by name, then by queue mode for uploads.
			moderateCalls := []map[string]any{}
			if moderate := scenario.Mock.Moderate; moderate != nil {
				options.Moderate = func(input ModerationInput) *Decision {
					var bytesBase64 any
					if input.Content.Bytes != nil {
						bytesBase64 = base64.StdEncoding.EncodeToString(input.Content.Bytes)
					}
					moderateCalls = append(moderateCalls, map[string]any{
						"trigger": input.Trigger, "queued": input.Queued, "assetId": input.Asset.ID,
						"name": input.Asset.Name, "text": input.Content.Text, "bytesBase64": bytesBase64,
					})
					spec, ok := moderate.ByName[input.Asset.Name]
					switch {
					case ok:
					case input.Trigger == TriggerUpload && input.Queued && moderate.Queued != nil:
						spec = *moderate.Queued
					case input.Trigger == TriggerUpload && !input.Queued && moderate.Analyzed != nil:
						spec = *moderate.Analyzed
					default:
						// The mock's default: queued work stays pending until CompleteProcessing.
						return DefaultModerate(input)
					}
					return spec.build()
				}
			}
			m, err := NewServerClient(options)
			if err != nil {
				t.Fatal(err)
			}
			ctx := context.Background()
			saved := map[string]any{}
			started := time.Now()
			for index, step := range scenario.Steps {
				runs := max(step.Repeat, 1)
				for run := 0; run < runs; run++ {
					label := fmt.Sprintf("step %d (%s)", index+1, step.Operation)
					if step.Repeat > 0 {
						label = fmt.Sprintf("step %d run %d (%s)", index+1, run+1, step.Operation)
					}
					var raw any = map[string]any{}
					if len(step.Args) > 0 {
						if err = json.Unmarshal(step.Args, &raw); err != nil {
							t.Fatal(err)
						}
					}
					args := resolve(raw, saved).(map[string]any)
					if reason := inexpressible(t, step.Operation, args); reason != "" {
						t.Logf("%s: skipped, %s", label, reason)
						continue
					}
					m.mu.Lock()
					m.lastStatus = 0
					m.mu.Unlock()
					var result any
					var servedResponse served
					if step.Operation == "cdn.serve" || step.Operation == "mock.fetchCdn" {
						var response *http.Response
						var serveErr error
						if step.Operation == "cdn.serve" {
							var cdnResponse *calmlens.CDNResponse
							cdnResponse, serveErr = m.CDN.Serve(ctx, calmlens.CDNServeOptions{CDNAssetURLOptions: decode[calmlens.CDNAssetURLOptions](t, args)})
							if serveErr == nil {
								response = cdnResponse.Response
							}
						} else {
							response, serveErr = m.FetchCDN(ctx, args["url"].(string))
						}
						err = serveErr
						if err == nil {
							body, _ := io.ReadAll(response.Body)
							response.Body.Close()
							servedResponse = served{status: response.StatusCode, header: response.Header, body: body}
						}
					} else {
						stepParams, stepParamsUsed = nil, false
						if step.RequestOptions != nil {
							stepParams = scenarioParams(t, resolve(step.RequestOptions, saved).(map[string]any))
						}
						result, err = runStep(t, ctx, m, step.Operation, args, moderateCalls)
						if stepParams != nil && !stepParamsUsed {
							t.Fatalf("%s: %s took no request options", label, step.Operation)
						}
						stepParams = nil
					}
					if want := step.Expect.Error; want != nil {
						var apiErr *calmlens.Error
						if !errors.As(err, &apiErr) {
							t.Fatalf("%s: got %v, want error %s", label, err, want.Code)
						}
						var status *int
						if apiErr.Status != 0 {
							status = &apiErr.Status
						}
						if string(apiErr.Code) != want.Code || !reflect.DeepEqual(status, want.Status) {
							t.Fatalf("%s: got %s (status %v), want %s (status %v): %v", label, apiErr.Code, apiErr.Status, want.Code, want.Status, err)
						}
						if want.Message != nil && apiErr.Message != *want.Message {
							t.Fatalf("%s: message %q, want %q", label, apiErr.Message, *want.Message)
						}
						checkErrorKind(t, label, err, want.Kind)
						if want.RetryAfter != nil && (apiErr.RetryAfter == nil || *apiErr.RetryAfter != time.Duration(*want.RetryAfter)*time.Second) {
							t.Fatalf("%s: Retry-After %v, want %ds", label, apiErr.RetryAfter, *want.RetryAfter)
						}
						details := normalize(t, apiErr.Details)
						// Details lists only the keys to compare, and objects in them (such as each of a
						// validation error's issues) only the fields to compare.
						for key, value := range want.Details {
							if got := at(details, key); !matchesFields(got, resolve(value, saved)) {
								t.Fatalf("%s: details.%s is %#v, want %#v", label, key, got, value)
							}
						}
						continue
					}
					if err != nil {
						t.Fatalf("%s: %v", label, err)
					}
					if want := step.Expect.HTTPStatus; want != nil {
						m.mu.Lock()
						got := m.lastStatus
						m.mu.Unlock()
						if got != *want {
							t.Fatalf("%s: final response status is %d, want %d", label, got, *want)
						}
					}
					if want := step.Expect.CDN; want != nil {
						checkCDN(t, label, servedResponse, want, saved)
					}
					if name := step.Expect.SameAs; name != "" {
						if want, ok := saved[name]; !ok || !reflect.DeepEqual(result, want) {
							t.Fatalf("%s: result is %#v, want the same as %s: %#v", label, result, name, want)
						}
					}
					for path, raw := range step.Expect.Result {
						got := at(result, path)
						if inner, ok := marker(raw, "$contains"); ok {
							wanted := resolve(inner, saved)
							items, _ := got.([]any)
							found := false
							for _, item := range items {
								found = found || reflect.DeepEqual(item, wanted)
							}
							if !found {
								t.Fatalf("%s: %s is %#v, want it to contain %#v", label, path, got, wanted)
							}
						} else if params, ok := marker(raw, "$queryJson"); ok {
							text, _ := got.(string)
							parsed, err := url.Parse(text)
							if err != nil {
								t.Fatalf("%s: %s is %q, not a URL", label, path, text)
							}
							for name, value := range params.(map[string]any) {
								var decoded any
								if err := json.Unmarshal([]byte(parsed.Query().Get(name)), &decoded); err != nil || !reflect.DeepEqual(decoded, value) {
									t.Fatalf("%s: %s ?%s is %q, want %#v", label, path, name, parsed.Query().Get(name), value)
								}
							}
						} else if prefix, ok := marker(raw, "$id"); ok {
							id, _ := got.(string)
							if !regexp.MustCompile(`^` + prefix.(string) + `_[0-9A-Za-z]{20}$`).MatchString(id) {
								t.Fatalf("%s: %s is %#v, want a new %s_ ID", label, path, got, prefix)
							}
						} else if want := resolve(raw, saved); !reflect.DeepEqual(got, want) {
							t.Fatalf("%s: %s is %#v, want %#v", label, path, got, want)
						}
					}
					if step.Save != "" {
						saved[step.Save] = result
					}
				}
			}
			// Mock waits take no real time.
			if elapsed := time.Since(started); elapsed > 5*time.Second {
				t.Fatalf("scenario took %s", elapsed)
			}
		})
	}
}

// checkErrorKind checks that err is the kind surface.json's errorKinds calls kind, and each kind
// above it, through errors.Is, and no other kind.
func checkErrorKind(t *testing.T, label string, err error, kind string) {
	t.Helper()
	surface := fixtures.Read[struct {
		ErrorKinds []struct {
			ID     string
			Parent *string
			Names  struct{ Go string }
		}
	}](t, "surface.json")
	want := map[string]bool{}
	for id := &kind; id != nil; {
		found := false
		for _, k := range surface.ErrorKinds {
			if k.ID == *id {
				want[k.Names.Go], id, found = true, k.Parent, true
				break
			}
		}
		if !found {
			t.Fatalf("%s: unknown error kind %q", label, *id)
		}
	}
	wrapped := fmt.Errorf("wrapped: %w", err)
	for name, sentinel := range errorKindSentinels {
		if errors.Is(wrapped, sentinel) != want[name] {
			t.Errorf("%s: errors.Is(err, calmlens.%s) = %v, want %v (kind %s)", label, name, !want[name], want[name], kind)
		}
	}
}

// TestMockValidationMessages checks the mock's validation messages against the API's: each case is
// a field's issue as the API's schema reports it for a request, with the value sent there (absent
// for a missing field), the reason for a refusal the API words by reason (variant) and, for an
// unknown field or a sort field listed twice, its name.
func TestMockValidationMessages(t *testing.T) {
	fixture := fixtures.Read[struct {
		Cases []map[string]any
	}](t, "mock-validation.json")
	if len(fixture.Cases) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range fixture.Cases {
		value, sent := c["value"]
		if !sent {
			value = absent
		}
		key, _ := c["key"].(string)
		variant, _ := c["variant"].(string)
		operation, path, code := c["operation"].(string), c["path"].(string), calmlens.ErrorCode(c["code"].(string))
		if got := mockValidationIssueMessage(operation, path, code, variant, value, key); got != c["message"] {
			t.Errorf("%s %s %s %s (%#v): got %q, want %q", operation, path, code, variant, value, got, c["message"])
		}
	}
}
