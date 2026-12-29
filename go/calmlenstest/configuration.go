package calmlenstest

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"calmlens.com/go/calmlens"
	"calmlens.com/go/calmlens/internal/contract"
)

// configurationStore holds the project's uploaders by key, its settings as last sent and its
// metadata fields in display order. Settings and metadata fields share one revision.
type configurationStore struct {
	uploaders map[string]calmlens.JSON
	revision  int
	settings  calmlens.JSON
	fields    []calmlens.JSON
}

func newConfigurationStore() configurationStore {
	return configurationStore{uploaders: map[string]calmlens.JSON{}, revision: 1, settings: calmlens.JSON{}, fields: []calmlens.JSON{}}
}

// sameJSON reports whether two values encode alike; maps encode with sorted keys.
func sameJSON(left, right any) bool {
	a, _ := json.Marshal(left)
	b, _ := json.Marshal(right)
	return string(a) == string(b)
}

// orDefault is value, or fallback when it is absent or null.
func orDefault(value, fallback any) any {
	if value == nil {
		return fallback
	}
	return value
}

// normalFileType is a file type as the API stores it: trimmed and lower-case.
func normalFileType(value string) string { return strings.ToLower(strings.TrimSpace(value)) }

// uniqueFileTypes is a list of file types as the API stores it: without repeats in the order sent,
// or null when it is empty or absent.
func uniqueFileTypes(value any) any {
	list, _ := value.([]any)
	if len(list) == 0 {
		return nil
	}
	unique := []any{}
	for _, item := range list {
		if fileType := normalFileType(text(item)); !slices.Contains(unique, any(fileType)) {
			unique = append(unique, fileType)
		}
	}
	return unique
}

// settingsByType is an uploader's settings by file type as the API stores them: types without
// settings are dropped, and none at all is null.
func settingsByType(value any) any {
	types, isObject := value.(map[string]any)
	if !isObject {
		return value
	}
	kept := map[string]any{}
	for kind, settings := range types {
		if object, ok := settings.(map[string]any); !ok || len(object) > 0 {
			kept[normalFileType(kind)] = settings
		}
	}
	if len(kept) == 0 {
		return nil
	}
	return kept
}

// uploaderSizeLimit is the largest upload of content type mime the uploader accepts: the limit of
// the closest file type with one, else the uploader's own, or 0 for none.
func uploaderSizeLimit(uploader calmlens.JSON, mime string) float64 {
	limits := map[string]float64{}
	for fileType, settings := range asJSON(uploader["byType"]) {
		if limit := number(asJSON(settings)["maxSizeInBytes"]); limit > 0 {
			limits[fileType] = limit
		}
	}
	if limit, ok := contract.LargestByFileType(limits, mime); ok {
		return limit
	}
	return number(uploader["maxSizeInBytes"])
}

// listUploaders pages the project's uploaders, or with projectId one project's, oldest first unless
// sort says otherwise.
func (m *MockServerClient) listUploaders(q url.Values) (any, error) {
	size, err := intRange(q, "pageSize", defaultPageSize, 1, maxPageSize)
	if err != nil {
		return nil, err
	}
	ordering, err := cursorOrdering(q, sortRule{Field: "createdAt", Direction: sortAscending})
	if err != nil {
		return nil, err
	}
	items := []calmlens.JSON{}
	for _, uploader := range m.config.uploaders {
		items = append(items, uploader)
	}
	return keysetPage(items, ordering, q.Get("cursor"), "uploaders:"+m.options.ProjectID, size)
}

func (m *MockServerClient) parseUploaderDefinition(definition map[string]any, path string, allowRevision bool) (calmlens.JSON, error) {
	fieldPath := func(name string) string {
		if path == "" {
			return name
		}
		return path + "." + name
	}
	if !allowRevision {
		if _, sent := definition["revision"]; sent {
			return nil, unknownField(path, "revision")
		}
	}
	if err := checkProcessingOptions(definition["processingOptions"], fieldPath("processingOptions")); err != nil {
		return nil, err
	}
	key, isKey := definition["key"].(string)
	switch {
	case !isKey:
		return nil, validation("validation/invalid-type", fieldPath("key"), field(definition, "key"))
	case key == "":
		return nil, validation("validation/too-small", fieldPath("key"), key)
	}
	name, err := saneName(fieldPath("name"), field(definition, "name"))
	if err != nil {
		return nil, err
	}
	values := calmlens.JSON{
		"key":                 key,
		"name":                name,
		"access":              orDefault(definition["access"], string(calmlens.UploaderAccessToken)),
		"enabled":             orDefault(definition["enabled"], true),
		"allowedContentTypes": uniqueFileTypes(definition["allowedContentTypes"]),
		"maxSizeInBytes":      definition["maxSizeInBytes"],
		"byType":              settingsByType(definition["byType"]),
		"folderId":            definition["folderId"],
		"policyId":            definition["policyId"],
		"visibility":          orDefault(definition["visibility"], string(calmlens.VisibilityPrivate)),
		"processingOptions":   definition["processingOptions"],
		"revealDecision":      orDefault(definition["revealDecision"], false),
		"allowOverwrite":      orDefault(definition["allowOverwrite"], false),
		"dailyUploadLimit":    definition["dailyUploadLimit"],
	}
	if text(values["access"]) == string(calmlens.UploaderAccessAnyone) && number(values["dailyUploadLimit"]) == 0 {
		return nil, fail(calmlens.CodeUploaderDailyLimitRequired)
	}
	return values, nil
}

// createUploader creates a new uploader in the project, refusing duplicate keys with uploader/key-taken.
func (m *MockServerClient) createUploader(body calmlens.JSON, now int64) (any, error) {
	values, err := m.parseUploaderDefinition(body, "", false)
	if err != nil {
		return nil, err
	}
	key := text(values["key"])
	if m.config.uploaders[key] != nil {
		failure := fail(calmlens.CodeUploaderKeyTaken).(*apiError)
		failure.details = calmlens.JSON{"key": key}
		return nil, failure
	}
	uploader := calmlens.JSON{"id": m.options.CreateID("upl"), "projectId": m.options.ProjectID, "createdByUserId": nil, "revision": 1, "createdAt": now, "updatedAt": now}
	for k, v := range values {
		uploader[k] = v
	}
	m.config.uploaders[key] = uploader
	return uploader, nil
}

// updateUploader updates an existing uploader by ID, checking its revision when sent.
func (m *MockServerClient) updateUploader(id string, body calmlens.JSON, now int64) (any, error) {
	var existing calmlens.JSON
	for _, candidate := range m.config.uploaders {
		if candidate["id"] == id {
			existing = candidate
			break
		}
	}
	if existing == nil {
		return nil, fail(calmlens.CodeUploaderNotFound)
	}
	if err := rejectUnknownKeys(body, "", []string{
		"revision", "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType",
		"folderId", "policyId", "visibility", "processingOptions", "revealDecision",
		"allowOverwrite", "dailyUploadLimit",
	}); err != nil {
		return nil, err
	}
	if revision, sent := body["revision"]; sent && number(revision) != number(existing["revision"]) {
		failure := fail(calmlens.CodeUploaderRevisionConflict).(*apiError)
		failure.details = calmlens.JSON{"key": existing["key"], "revision": existing["revision"]}
		return nil, failure
	}
	merged := calmlens.JSON{
		"key":                 existing["key"],
		"name":                existing["name"],
		"access":              existing["access"],
		"enabled":             existing["enabled"],
		"allowedContentTypes": existing["allowedContentTypes"],
		"maxSizeInBytes":      existing["maxSizeInBytes"],
		"byType":              existing["byType"],
		"folderId":            existing["folderId"],
		"policyId":            existing["policyId"],
		"visibility":          existing["visibility"],
		"processingOptions":   existing["processingOptions"],
		"revealDecision":      existing["revealDecision"],
		"allowOverwrite":      existing["allowOverwrite"],
		"dailyUploadLimit":    existing["dailyUploadLimit"],
	}
	for _, fieldKey := range []string{
		"name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType",
		"folderId", "policyId", "visibility", "processingOptions", "revealDecision",
		"allowOverwrite", "dailyUploadLimit",
	} {
		if value, ok := body[fieldKey]; ok {
			merged[fieldKey] = value
		}
	}
	values, err := m.parseUploaderDefinition(merged, "", false)
	if err != nil {
		return nil, err
	}
	unchanged := true
	for k, v := range values {
		unchanged = unchanged && sameJSON(v, existing[k])
	}
	if unchanged {
		return existing, nil
	}
	uploader := maps.Clone(existing)
	for k, v := range values {
		uploader[k] = v
	}
	uploader["revision"] = number(existing["revision"]) + 1
	uploader["updatedAt"] = now
	m.config.uploaders[text(uploader["key"])] = uploader
	return uploader, nil
}

// ensureUploaders creates or replaces uploaders by key. Like the API, every uploader's revision and
// settings are checked before any is saved, and an unchanged uploader keeps its revision.
func (m *MockServerClient) ensureUploaders(body calmlens.JSON, now int64) (any, error) {
	definitions, isList := body["uploaders"].([]any)
	if !isList {
		return nil, validation("validation/invalid-type", "uploaders", field(body, "uploaders"))
	}
	if len(definitions) == 0 {
		return nil, validation("validation/too-small", "uploaders", definitions)
	}
	type plan struct {
		existing, values calmlens.JSON
	}
	plans := make([]plan, 0, len(definitions))
	for index, value := range definitions {
		definition, isObject := value.(map[string]any)
		if !isObject {
			return nil, validation("validation/invalid-type", fmt.Sprintf("uploaders.%d", index), value)
		}
		values, err := m.parseUploaderDefinition(definition, fmt.Sprintf("uploaders.%d", index), true)
		if err != nil {
			return nil, err
		}
		key := text(values["key"])
		existing := m.config.uploaders[key]
		current := 0.0
		if existing != nil {
			current = number(existing["revision"])
		}
		if revision, sent := definition["revision"]; sent && number(revision) != current {
			failure := fail(calmlens.CodeUploaderRevisionConflict).(*apiError)
			failure.details = calmlens.JSON{"key": key, "revision": current}
			return nil, failure
		}
		plans = append(plans, plan{existing, values})
	}
	result := []calmlens.JSON{}
	for _, planned := range plans {
		existing := planned.existing
		if existing != nil {
			unchanged := true
			for key, value := range planned.values {
				unchanged = unchanged && sameJSON(value, existing[key])
			}
			if unchanged {
				result = append(result, existing)
				continue
			}
		}
		uploader := calmlens.JSON{"projectId": m.options.ProjectID, "createdByUserId": nil, "updatedAt": now}
		for key, value := range planned.values {
			uploader[key] = value
		}
		if existing != nil {
			uploader["id"], uploader["createdAt"], uploader["revision"] = existing["id"], existing["createdAt"], number(existing["revision"])+1
		} else {
			uploader["id"], uploader["createdAt"], uploader["revision"] = m.options.CreateID("upl"), now, 1
		}
		m.config.uploaders[text(uploader["key"])] = uploader
		result = append(result, uploader)
	}
	return calmlens.JSON{"uploaders": result}, nil
}

// applyUploader is an API-key upload through an uploader, as the API applies it: the uploader gives
// the folder and visibility, which the upload can't change, and the processing options unless the
// upload sets its own, and refuses types and sizes it doesn't accept. mime and size describe the
// upload's content, when hasContent. options is returned as it is without an uploader.
func (m *MockServerClient) applyUploader(options calmlens.JSON, hasContent bool, mime string, size int64) (calmlens.JSON, error) {
	if err := checkProcessingOptions(options["processingOptions"], "processingOptions"); err != nil {
		return nil, err
	}
	if err := checkUploadFolder(options); err != nil {
		return nil, err
	}
	id := text(options["uploaderId"])
	if id == "" {
		return options, nil
	}
	var uploader calmlens.JSON
	for _, candidate := range m.config.uploaders {
		if candidate["id"] == id {
			uploader = candidate
		}
	}
	if uploader == nil {
		return nil, fail(calmlens.CodeUploaderNotFound)
	}
	if uploader["enabled"] != true {
		return nil, fail(calmlens.CodeUploaderDisabled)
	}
	notAllowed := func(field string) error {
		failure := fail(calmlens.CodeUploaderFieldNotAllowed).(*apiError)
		failure.details = calmlens.JSON{"field": field}
		return failure
	}
	if folder := text(uploader["folderId"]); folder != "" && text(options["folderId"]) != "" && options["folderId"] != folder {
		return nil, notAllowed("folderId")
	}
	if text(uploader["folderId"]) != "" && options["folder"] != nil {
		return nil, notAllowed("folder")
	}
	if text(options["visibility"]) != "" && options["visibility"] != uploader["visibility"] {
		return nil, notAllowed("visibility")
	}
	// Replacing an asset by external ID is the uploader's to allow.
	if options["overwrite"] == true && uploader["allowOverwrite"] != true {
		return nil, notAllowed("overwrite")
	}
	if hasContent {
		allowed, _ := uploader["allowedContentTypes"].([]any)
		if len(allowed) > 0 && !acceptedByUploader(mime, allowed) {
			failure := fail(calmlens.CodeUploadUnsupportedType).(*apiError)
			failure.details = calmlens.JSON{"source": "uploader", "contentType": mime, "allowedContentTypes": allowed}
			return nil, failure
		}
		if limit := uploaderSizeLimit(uploader, mime); limit > 0 && float64(size) > limit {
			failure := fail(calmlens.CodeUploadTooLarge).(*apiError)
			failure.details = calmlens.JSON{"limitBytes": limit, "source": "uploader"}
			return nil, failure
		}
	}
	applied := maps.Clone(options)
	applied["visibility"] = uploader["visibility"]
	// The uploader's folder, else the one the upload names, else the project's default folder.
	if uploader["folderId"] != nil {
		applied["folderId"] = uploader["folderId"]
	} else if text(options["folderId"]) == "" {
		applied["folderId"] = asJSON(m.projectSettings()["settings"])["defaultFolderId"]
	}
	overrides := mergePatch(nil, asJSON(applied["processingOptions"]))
	applied["processingOptions"] = mergePatch(uploader["processingOptions"], overrides)
	return applied, nil
}

// acceptedByUploader reports whether content type mime is of one of an uploader's allowed file types.
func acceptedByUploader(mime string, allowed []any) bool {
	return slices.ContainsFunc(allowed, func(fileType any) bool { return contract.MatchesFileType(text(fileType), mime) })
}

// uploaderRoute answers GET, PATCH and DELETE on /uploaders/:id.
func (m *MockServerClient) uploaderRoute(method, id, suffix string, body calmlens.JSON, now int64) (any, error) {
	if suffix != "" {
		return nil, errUnknownRoute
	}
	switch method {
	case "GET":
		for _, uploader := range m.config.uploaders {
			if uploader["id"] == id {
				return uploader, nil
			}
		}
		return nil, fail(calmlens.CodeUploaderNotFound)
	case "PATCH":
		return m.updateUploader(id, body, now)
	case "DELETE":
		for key, uploader := range m.config.uploaders {
			if uploader["id"] == id {
				delete(m.config.uploaders, key)
				return calmlens.JSON{}, nil
			}
		}
		return nil, fail(calmlens.CodeUploaderNotFound)
	default:
		return nil, errUnknownRoute
	}
}

// retrieveProjectUsage returns the project's usage totals and daily counts for the period.
func (m *MockServerClient) retrieveProjectUsage(q url.Values, now int64) (any, error) {
	for _, key := range slices.Sorted(maps.Keys(q)) {
		if key != "period" {
			return nil, unknownField("", key)
		}
	}
	periodKind := "month"
	if q.Has("period") {
		periodKind = q.Get("period")
		if err := checkEnum(periodKind, "period", []string{"month", "year"}); err != nil {
			return nil, err
		}
	}
	current := time.UnixMilli(now).UTC()
	var start, end int64
	if periodKind == "year" {
		start = time.Date(current.Year()-1, current.Month(), current.Day(), 0, 0, 0, 0, time.UTC).UnixMilli()
		end = now
	} else {
		start = time.Date(current.Year(), current.Month(), 1, 0, 0, 0, 0, time.UTC).UnixMilli()
		end = time.Date(current.Year(), current.Month()+1, 1, 0, 0, 0, 0, time.UTC).UnixMilli() - 1
	}
	today := current.Format("2006-01-02")
	var imageCount, textCount float64
	for _, asset := range m.DatabaseStorage.Assets {
		if asset["projectId"] != m.options.ProjectID {
			continue
		}
		switch text(asset["type"]) {
		case string(calmlens.AssetTypeImage):
			imageCount++
		case string(calmlens.AssetTypePlaintextDocument):
			textCount++
		}
	}
	meter := func(name string, quantity float64) calmlens.JSON {
		daily := []calmlens.JSON{}
		if quantity > 0 {
			daily = append(daily, calmlens.JSON{"date": today, "quantity": quantity})
		}
		return calmlens.JSON{"meter": name, "quantity": quantity, "daily": daily}
	}
	return calmlens.JSON{
		"projectId": m.options.ProjectID,
		"period":    calmlens.JSON{"kind": periodKind, "start": start, "end": end},
		"updatedAt": now,
		"meters": []calmlens.JSON{
			meter("asset_search", 0),
			meter("asset_media_search_indexing", 0),
			meter("asset_storage_mb_hours", 0),
			meter("asset_read", 0),
			meter("image_transformed", 0),
			meter("website_ingestion", 0),
			meter("text_classification_tokens", textCount),
			meter("image_classification", imageCount),
			meter("ocr_classification", 0),
			meter("stream_encoding_minutes", 0),
		},
	}, nil
}

// projectSettings is the settings resource, with defaults filled in.
func (m *MockServerClient) projectSettings() calmlens.JSON {
	settings := calmlens.JSON{
		"retainContent": true, "blockUnmoderatedAssets": true, "storeSensitiveMetadata": false,
		"streamingEnabled": false, "streamingMaxResolution": "2160p", "autoTaggingEnabled": false, "aiMediaSearchEnabled": false, "remoteUrlRule": nil,
		"trashRetentionDays": 30,
		"origins":            []any{}, "defaultFolderId": nil, "humanCheck": "invisible", "nativeApps": false, "allowUploadsFromAnyOrigin": false,
	}
	for key, value := range m.config.settings {
		settings[key] = value
	}
	humanReview := calmlens.JSON{"allowedSamplePercent": 0, "restrictedSamplePercent": 0, "uncertaintyMarginPercent": 0, "reviewMissingEvidence": false}
	if sent, ok := m.config.settings["humanReview"].(map[string]any); ok {
		for key, value := range sent {
			humanReview[key] = value
		}
	}
	settings["humanReview"] = humanReview
	// Like the API, which merges a patch with the settings' defaults: what is stored changes the
	// defaults member by member.
	for key, defaults := range defaultAuthorSettings() {
		if stored, ok := m.config.settings[key].(map[string]any); ok {
			defaults = mergePatch(defaults, stored)
		}
		settings[key] = defaults
	}
	settings["discussions"] = resolveDiscussionSettings(asJSON(m.config.settings["discussions"]), defaultDiscussionSettings())
	settings["theme"] = resolveSiteTheme(asJSON(m.config.settings["theme"]), defaultSiteTheme())
	return calmlens.JSON{
		"projectId":            m.options.ProjectID,
		"revision":             m.config.revision,
		"avatarUploaderId":     nil,
		"attachmentUploaderId": nil,
		"settings":             settings,
	}
}

// defaultAuthorSettings are the author rule and bot and spam signal settings a project starts with.
func defaultAuthorSettings() calmlens.JSON {
	return calmlens.JSON{
		"authorRules": map[string]any{"enabled": false, "strikes": 3, "windowDays": 30, "status": "watched", "durationDays": 7},
		"authorSignals": map[string]any{
			"velocity":   map[string]any{"enabled": false, "uploads": 30, "windowMinutes": 10, "effect": "watch", "durationDays": 1},
			"repetition": map[string]any{"enabled": true, "copies": 5, "windowHours": 24, "acrossAuthors": false, "effect": "watch", "durationDays": 7},
		},
	}
}

// checkSettingsRevision refuses a sent revision that isn't the current one; nil isn't checked.
func (m *MockServerClient) checkSettingsRevision(revision any) error {
	if revision != nil && number(revision) != float64(m.config.revision) {
		return fail(calmlens.CodeProjectSettingsRevisionConflict)
	}
	return nil
}

func (m *MockServerClient) checkDefaultFolder(value any, path string) error {
	if value == nil {
		return nil
	}
	id, isText := value.(string)
	if !isText {
		return validation("validation/invalid-type", path, value)
	}
	if _, err := m.folder(id); err != nil {
		return err
	}
	return nil
}

// normalizePatchedProjectSettings restores null on nested nullable fields after RFC 7396 mergePatch.
func normalizePatchedProjectSettings(settings calmlens.JSON) calmlens.JSON {
	copySettings := maps.Clone(settings)
	if disc, ok := copySettings["discussions"].(map[string]any); ok {
		nextDisc := maps.Clone(disc)
		if _, exists := nextDisc["closeAfterDays"]; !exists {
			nextDisc["closeAfterDays"] = nil
		}
		copySettings["discussions"] = nextDisc
	}
	if theme, ok := copySettings["theme"].(map[string]any); ok {
		nextTheme := maps.Clone(theme)
		if _, exists := nextTheme["radius"]; !exists {
			nextTheme["radius"] = nil
		}
		if _, exists := nextTheme["fontFamily"]; !exists {
			nextTheme["fontFamily"] = nil
		}
		for _, scheme := range []string{"light", "dark"} {
			if pal, ok := nextTheme[scheme].(map[string]any); ok {
				nextPal := calmlens.JSON{"primary": nil, "surface": nil}
				for k, v := range pal {
					nextPal[k] = v
				}
				nextTheme[scheme] = nextPal
			}
		}
		copySettings["theme"] = nextTheme
	}
	return copySettings
}

func (m *MockServerClient) validateSettingsFields(settings calmlens.JSON, mergePatchMode bool) (calmlens.JSON, error) {
	checked := maps.Clone(settings)
	if origins, ok := settings["origins"]; ok && !(mergePatchMode && origins == nil) {
		normalized, err := checkSiteOrigins(origins, "settings.origins")
		if err != nil {
			return nil, err
		}
		checked["origins"] = normalized
	}
	if folderID, ok := settings["defaultFolderId"]; ok {
		if err := m.checkDefaultFolder(folderID, "settings.defaultFolderId"); err != nil {
			return nil, err
		}
	}
	if humanCheck, ok := settings["humanCheck"]; ok && !(mergePatchMode && humanCheck == nil) {
		if err := checkEnum(humanCheck, "settings.humanCheck", siteHumanChecks); err != nil {
			return nil, err
		}
	}
	if maxResolution, ok := settings["streamingMaxResolution"]; ok && !(mergePatchMode && maxResolution == nil) {
		if err := checkEnum(maxResolution, "settings.streamingMaxResolution", []string{"1080p", "1440p", "2160p"}); err != nil {
			return nil, err
		}
	}
	if nativeApps, ok := settings["nativeApps"]; ok && !(mergePatchMode && nativeApps == nil) {
		if _, isBool := nativeApps.(bool); !isBool {
			return nil, validation("validation/invalid-type", "settings.nativeApps", nativeApps)
		}
	}
	if allowUploadsFromAnyOrigin, ok := settings["allowUploadsFromAnyOrigin"]; ok && !(mergePatchMode && allowUploadsFromAnyOrigin == nil) {
		if _, isBool := allowUploadsFromAnyOrigin.(bool); !isBool {
			return nil, validation("validation/invalid-type", "settings.allowUploadsFromAnyOrigin", allowUploadsFromAnyOrigin)
		}
	}
	if discussions, ok := settings["discussions"]; ok && !(mergePatchMode && discussions == nil) {
		checkedDisc, err := checkDiscussionSettings(discussions, "settings.discussions", mergePatchMode)
		if err != nil {
			return nil, err
		}
		if mergePatchMode {
			checked["discussions"] = checkedDisc
		} else {
			checked["discussions"] = resolveDiscussionSettings(checkedDisc, defaultDiscussionSettings())
		}
	}
	if theme, ok := settings["theme"]; ok && !(mergePatchMode && theme == nil) {
		checkedTheme, err := checkSiteTheme(theme, "settings.theme", mergePatchMode)
		if err != nil {
			return nil, err
		}
		if mergePatchMode {
			checked["theme"] = checkedTheme
		} else {
			checked["theme"] = resolveSiteTheme(checkedTheme, defaultSiteTheme())
		}
	}
	return checked, nil
}

// updateProjectSettings replaces the settings: those left out return to their defaults. Only a real
// change moves the revision.
func (m *MockServerClient) updateProjectSettings(body calmlens.JSON) (any, error) {
	if err := m.checkSettingsRevision(body["revision"]); err != nil {
		return nil, err
	}
	rawSettings, ok := body["settings"].(map[string]any)
	if !ok {
		return nil, validation("validation/invalid-type", "settings", field(body, "settings"))
	}
	settings, err := m.validateSettingsFields(rawSettings, false)
	if err != nil {
		return nil, err
	}
	before, previous := m.projectSettings()["settings"], m.config.settings
	m.config.settings = settings
	if sameJSON(m.projectSettings()["settings"], before) {
		m.config.settings = previous
	} else {
		m.config.revision++
	}
	return m.projectSettings(), nil
}

// patchProjectSettings applies a JSON Merge Patch to the settings: null returns a setting to its
// default. Only a real change moves the revision.
func (m *MockServerClient) patchProjectSettings(body calmlens.JSON) (any, error) {
	if err := m.checkSettingsRevision(body["revision"]); err != nil {
		return nil, err
	}
	rawPatch, ok := body["settings"].(map[string]any)
	if !ok {
		return nil, validation("validation/invalid-type", "settings", field(body, "settings"))
	}
	checkedPatch, err := m.validateSettingsFields(rawPatch, true)
	if err != nil {
		return nil, err
	}
	current := asJSON(m.projectSettings()["settings"])
	merged, _ := mergePatch(current, checkedPatch).(map[string]any)
	normalized := normalizePatchedProjectSettings(merged)
	return m.updateProjectSettings(calmlens.JSON{"revision": body["revision"], "settings": normalized})
}

// mergePatch applies patch to target as JSON Merge Patch (RFC 7396) does: objects merge member
// by member, null removes a member and anything else replaces it. Neither is changed.
func mergePatch(target, patch any) any {
	members, isObject := patch.(map[string]any)
	if !isObject {
		return cloneJSON(patch)
	}
	result := map[string]any{}
	if current, ok := target.(map[string]any); ok {
		for key, value := range current {
			result[key] = value
		}
	}
	for key, value := range members {
		if value == nil {
			delete(result, key)
		} else {
			result[key] = mergePatch(result[key], value)
		}
	}
	return result
}

var (
	metadataFieldIDPattern    = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9._-]*$`)
	metadataFieldColorPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	metadataFieldTypes        = []string{"string", "number", "boolean", "date", "url", "select"}
	metadataFieldIcons        = []string{"tag", "hash", "user", "folder", "layers", "photo", "link"}
)

func normalizeMetadataField(raw map[string]any, path string) (calmlens.JSON, error) {
	fieldPath := func(name string) string {
		if path == "" {
			return name
		}
		return path + "." + name
	}
	id, err := checkString(field(raw, "id"), fieldPath("id"), 1, 128)
	if err != nil {
		return nil, err
	}
	if !metadataFieldIDPattern.MatchString(id) {
		return nil, validation("validation/invalid-format", fieldPath("id"), id)
	}
	title, err := checkString(field(raw, "title"), fieldPath("title"), 1, 100)
	if err != nil {
		return nil, err
	}
	var description any
	if desc, ok := raw["description"]; ok && desc != nil {
		trimmed, err := checkString(desc, fieldPath("description"), 0, 500)
		if err != nil {
			return nil, err
		}
		if trimmed != "" {
			description = trimmed
		}
	}
	fieldType := field(raw, "type")
	if err := checkEnum(fieldType, fieldPath("type"), metadataFieldTypes); err != nil {
		return nil, err
	}
	var allowedValues []any
	if value := raw["allowedValues"]; value != nil {
		if allowedValues, err = checkAllowedValues(value, fieldPath("allowedValues")); err != nil {
			return nil, err
		}
	}
	icon := orDefault(raw["icon"], "tag")
	if err := checkEnum(icon, fieldPath("icon"), metadataFieldIcons); err != nil {
		return nil, err
	}
	colorValue := orDefault(raw["color"], "#64748b")
	color, isStr := colorValue.(string)
	if !isStr {
		return nil, validation("validation/invalid-type", fieldPath("color"), colorValue)
	}
	if !metadataFieldColorPattern.MatchString(color) {
		return nil, validation("validation/invalid-format", fieldPath("color"), color)
	}
	// Only a "select" field lists its allowed values, and it must.
	if (fieldType == "select") != (allowedValues != nil) {
		return nil, validation("validation/invalid-value", fieldPath("allowedValues"), raw["allowedValues"])
	}
	normalized := calmlens.JSON{
		"id":    id,
		"title": title,
		"type":  fieldType,
		"icon":  icon,
		"color": color,
	}
	if description != nil {
		normalized["description"] = description
	}
	if allowedValues != nil {
		normalized["allowedValues"] = allowedValues
	}
	return normalized, nil
}

// checkAllowedValues checks the values a "select" metadata field takes: 1 to 100, each once.
func checkAllowedValues(value any, path string) ([]any, error) {
	items, ok := value.([]any)
	if !ok {
		return nil, validation("validation/invalid-type", path, value)
	}
	values := make([]any, 0, len(items))
	unique := true
	for i, item := range items {
		trimmed, err := checkString(item, fmt.Sprintf("%s.%d", path, i), 1, 100)
		if err != nil {
			return nil, err
		}
		unique = unique && !slices.Contains(values, any(trimmed))
		values = append(values, trimmed)
	}
	switch {
	case len(values) == 0:
		return nil, validation("validation/too-small", path, value)
	case len(values) > 100:
		return nil, validation("validation/too-big", path, value)
	case !unique:
		return nil, validation("validation/invalid-value", path, value)
	}
	return values, nil
}

// metadataFields is the metadata fields resource.
func (m *MockServerClient) metadataFields() calmlens.JSON {
	return calmlens.JSON{"projectId": m.options.ProjectID, "revision": m.config.revision, "fields": m.config.fields}
}

func (m *MockServerClient) getMetadataField(id string) (any, error) {
	for _, f := range m.config.fields {
		if text(f["id"]) == id {
			return f, nil
		}
	}
	failure := fail(calmlens.CodeMetadataFieldNotFound).(*apiError)
	failure.details = calmlens.JSON{"fieldId": id}
	return nil, failure
}

func (m *MockServerClient) createMetadataField(body calmlens.JSON) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"revision", "id", "title", "description", "type", "allowedValues", "icon", "color"}); err != nil {
		return nil, err
	}
	if err := m.checkSettingsRevision(body["revision"]); err != nil {
		return nil, err
	}
	created, err := normalizeMetadataField(body, "")
	if err != nil {
		return nil, err
	}
	id := text(created["id"])
	for _, f := range m.config.fields {
		if text(f["id"]) == id {
			failure := fail(calmlens.CodeMetadataFieldAlreadyExists).(*apiError)
			failure.details = calmlens.JSON{"fieldId": id}
			return nil, failure
		}
	}
	m.config.fields = append(m.config.fields, created)
	m.config.revision++
	return created, nil
}

func (m *MockServerClient) updateMetadataField(id string, body calmlens.JSON) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"revision", "title", "description", "type", "allowedValues", "icon", "color"}); err != nil {
		return nil, err
	}
	index := slices.IndexFunc(m.config.fields, func(f calmlens.JSON) bool { return text(f["id"]) == id })
	if index < 0 {
		failure := fail(calmlens.CodeMetadataFieldNotFound).(*apiError)
		failure.details = calmlens.JSON{"fieldId": id}
		return nil, failure
	}
	if err := m.checkSettingsRevision(body["revision"]); err != nil {
		return nil, err
	}
	existing := m.config.fields[index]
	candidate := maps.Clone(existing)
	// A field that stops being a "select" loses its list.
	if orDefault(body["type"], text(existing["type"])) != "select" {
		delete(candidate, "allowedValues")
	}
	for _, k := range []string{"title", "type", "allowedValues", "icon", "color"} {
		if v, ok := body[k]; ok {
			candidate[k] = v
		}
	}
	if desc, ok := body["description"]; ok {
		if desc == nil {
			delete(candidate, "description")
		} else {
			candidate["description"] = desc
		}
	}
	updated, err := normalizeMetadataField(candidate, "")
	if err != nil {
		return nil, err
	}
	if !sameJSON(updated, existing) {
		m.config.fields[index] = updated
		m.config.revision++
	}
	return updated, nil
}

// ensureMetadataFields creates or replaces fields by ID, keeping the others in order and adding new
// ones at the end. Only a real change moves the revision.
func (m *MockServerClient) ensureMetadataFields(body calmlens.JSON) (any, error) {
	if err := m.checkSettingsRevision(body["revision"]); err != nil {
		return nil, err
	}
	sent, isList := body["fields"].([]any)
	if !isList {
		return nil, validation("validation/invalid-type", "fields", field(body, "fields"))
	}
	if len(sent) == 0 {
		return nil, validation("validation/too-small", "fields", sent)
	}
	normalizedSent := make([]calmlens.JSON, 0, len(sent))
	byID := map[string]calmlens.JSON{}
	for index, value := range sent {
		raw, isObj := value.(map[string]any)
		if !isObj {
			return nil, validation("validation/invalid-type", fmt.Sprintf("fields.%d", index), value)
		}
		fieldDef, err := normalizeMetadataField(raw, fmt.Sprintf("fields.%d", index))
		if err != nil {
			return nil, err
		}
		normalizedSent = append(normalizedSent, fieldDef)
		byID[text(fieldDef["id"])] = fieldDef
	}
	merged := make([]calmlens.JSON, 0, len(m.config.fields)+len(normalizedSent))
	known := map[string]bool{}
	for _, f := range m.config.fields {
		id := text(f["id"])
		known[id] = true
		if replacement, ok := byID[id]; ok {
			f = replacement
		}
		merged = append(merged, f)
	}
	for _, f := range normalizedSent {
		if !known[text(f["id"])] {
			merged = append(merged, f)
		}
	}
	if !sameJSON(merged, m.config.fields) {
		m.config.fields = merged
		m.config.revision++
	}
	return m.metadataFields(), nil
}

// deleteMetadataField deletes a field definition, refusing an unknown field before a stale revision
// like the API.
func (m *MockServerClient) deleteMetadataField(id string, q url.Values) (any, error) {
	// The query is read first, as the API's schema reads it (z.coerce.number()): a revision is a
	// whole number above 0.
	revision := -1.0
	if q.Has("revision") {
		read, err := coercedPositiveInt("revision", q.Get("revision"))
		if err != nil {
			return nil, err
		}
		revision = float64(read)
	}
	remaining := make([]calmlens.JSON, 0, len(m.config.fields))
	for _, field := range m.config.fields {
		if text(field["id"]) != id {
			remaining = append(remaining, field)
		}
	}
	if len(remaining) == len(m.config.fields) {
		failure := fail(calmlens.CodeMetadataFieldNotFound).(*apiError)
		failure.details = calmlens.JSON{"fieldId": id}
		return nil, failure
	}
	if revision >= 0 {
		if err := m.checkSettingsRevision(revision); err != nil {
			return nil, err
		}
	}
	m.config.fields = remaining
	m.config.revision++
	return m.metadataFields(), nil
}

func checkProcessingOptions(value any, path string) error {
	if value == nil {
		return nil
	}
	options, err := checkObject(value, path)
	if err != nil {
		return err
	}
	return rejectUnknownKeys(options, path, []string{"retainContent", "storeSensitiveMetadata", "detectRepeats", "features"})
}
