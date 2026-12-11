package calmlenstest

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/url"
	"slices"
	"strings"

	"calmlens.com/go/calmlens"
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

// uniqueList is a list without repeats in the order sent, or null when it is empty or absent.
func uniqueList(value any) any {
	list, _ := value.([]any)
	if len(list) == 0 {
		return nil
	}
	seen := map[string]bool{}
	unique := []any{}
	for _, item := range list {
		if name := text(item); !seen[name] {
			seen[name] = true
			unique = append(unique, item)
		}
	}
	return unique
}

// listUploaders pages the project's uploaders, or with siteId one site's, oldest first unless
// sort says otherwise.
func (m *MockServerClient) listUploaders(q url.Values) (any, error) {
	siteID := q.Get("siteId")
	if siteID != "" {
		if _, err := m.findSite(siteID); err != nil {
			return nil, err
		}
	}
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
		if siteID == "" || uploader["siteId"] == siteID {
			items = append(items, uploader)
		}
	}
	return keysetPage(items, ordering, q.Get("cursor"), "uploaders:"+m.options.ProjectID+":"+siteID, size)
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
		key, isKey := definition["key"].(string)
		switch {
		case !isKey:
			return nil, validation("validation/invalid-type", fmt.Sprintf("uploaders.%d.key", index), field(definition, "key"))
		case key == "":
			return nil, validation("validation/too-small", fmt.Sprintf("uploaders.%d.key", index), key)
		}
		name, err := saneName(fmt.Sprintf("uploaders.%d.name", index), field(definition, "name"))
		if err != nil {
			return nil, err
		}
		siteID, isSiteID := definition["siteId"].(string)
		if !isSiteID {
			return nil, validation("validation/invalid-type", fmt.Sprintf("uploaders.%d.siteId", index), field(definition, "siteId"))
		}
		if _, err := m.findSite(siteID); err != nil {
			return nil, fail(calmlens.CodeUploaderInvalidSite)
		}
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
		values := calmlens.JSON{
			"key": key, "siteId": siteID, "name": name,
			"access":              orDefault(definition["access"], string(calmlens.UploaderAccessToken)),
			"enabled":             orDefault(definition["enabled"], true),
			"allowedContentTypes": uniqueList(definition["allowedContentTypes"]),
			"maxSizeInBytes":      definition["maxSizeInBytes"],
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
	id := text(options["uploaderId"])
	if id == "" {
		// A server upload may name one of the project's sites.
		if siteID := text(options["siteId"]); siteID != "" {
			if _, err := m.findSite(siteID); err != nil {
				return nil, err
			}
		}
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
	// The upload takes the uploader's site, which must still be in the project.
	site, err := m.findSite(text(uploader["siteId"]))
	if err != nil {
		return nil, err
	}
	if siteID := text(options["siteId"]); siteID != "" && siteID != site["id"] {
		return nil, notAllowed("siteId")
	}
	if folder := text(uploader["folderId"]); folder != "" && text(options["folderId"]) != "" && options["folderId"] != folder {
		return nil, notAllowed("folderId")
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
		if len(allowed) > 0 && !acceptedByUploader(text(options["name"]), mime, allowed) {
			failure := fail(calmlens.CodeUploadUnsupportedType).(*apiError)
			failure.details = calmlens.JSON{"source": "uploader", "contentType": mime, "allowedContentTypes": allowed}
			return nil, failure
		}
		if limit := number(uploader["maxSizeInBytes"]); limit > 0 && float64(size) > limit {
			failure := fail(calmlens.CodeUploadTooLarge).(*apiError)
			failure.details = calmlens.JSON{"limitBytes": limit, "source": "uploader"}
			return nil, failure
		}
	}
	applied := maps.Clone(options)
	applied["visibility"] = uploader["visibility"]
	applied["siteId"] = site["id"]
	// The uploader's folder, else the one the upload names, else the site's default folder.
	if uploader["folderId"] != nil {
		applied["folderId"] = uploader["folderId"]
	} else if text(options["folderId"]) == "" {
		applied["folderId"] = site["defaultFolderId"]
	}
	if applied["processingOptions"] == nil && uploader["processingOptions"] != nil {
		applied["processingOptions"] = uploader["processingOptions"]
	}
	processing := maps.Clone(asJSON(applied["processingOptions"]))
	if processing == nil {
		processing = calmlens.JSON{}
	}
	if processing["retainContent"] == nil {
		processing["retainContent"] = asJSON(uploader["processingOptions"])["retainContent"]
	}
	applied["processingOptions"] = processing
	return applied, nil
}

// acceptedByUploader reads an uploader's allowed types as the browser's file accept patterns: a
// wildcard, a type family such as image/*, a file extension or an exact type.
func acceptedByUploader(name, mime string, allowed []any) bool {
	name, mime = strings.ToLower(name), strings.ToLower(mime)
	return slices.ContainsFunc(allowed, func(value any) bool {
		pattern := strings.ToLower(strings.TrimSpace(text(value)))
		switch {
		case pattern == "*", pattern == "*/*":
			return true
		case strings.HasSuffix(pattern, "/*"):
			return strings.HasPrefix(mime, strings.TrimSuffix(pattern, "*"))
		case strings.HasPrefix(pattern, "."):
			return strings.HasSuffix(name, pattern)
		}
		return mime == pattern
	})
}

// uploaderRoute answers /uploaders/:id, of which the mock serves only delete.
func (m *MockServerClient) uploaderRoute(method, id, suffix string) (any, error) {
	if method != "DELETE" || suffix != "" {
		return nil, errUnknownRoute
	}
	for key, uploader := range m.config.uploaders {
		if uploader["id"] == id {
			delete(m.config.uploaders, key)
			return calmlens.JSON{}, nil
		}
	}
	return nil, fail(calmlens.CodeUploaderNotFound)
}

// projectSettings is the settings resource, with defaults filled in.
func (m *MockServerClient) projectSettings() calmlens.JSON {
	settings := calmlens.JSON{
		"retainContent": true, "blockUnmoderatedAssets": true, "storeSensitiveMetadata": false,
		"streamingEnabled": false, "autoTaggingEnabled": false, "aiMediaSearchEnabled": false, "remoteUrlRule": nil,
		"trashRetentionDays": 30,
		"unsignedTransforms": calmlens.JSON{"widths": []any{320, 640, 960, 1280, 1920, 2560}, "heights": []any{}},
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
	return calmlens.JSON{"projectId": m.options.ProjectID, "revision": m.config.revision, "settings": settings}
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

// updateProjectSettings replaces the settings: those left out return to their defaults. Only a real
// change moves the revision.
func (m *MockServerClient) updateProjectSettings(body calmlens.JSON) (any, error) {
	if err := m.checkSettingsRevision(body["revision"]); err != nil {
		return nil, err
	}
	settings, ok := body["settings"].(map[string]any)
	if !ok {
		return nil, validation("validation/invalid-type", "settings", field(body, "settings"))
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
	patch, ok := body["settings"].(map[string]any)
	if !ok {
		return nil, validation("validation/invalid-type", "settings", field(body, "settings"))
	}
	merged, _ := mergePatch(m.config.settings, patch).(map[string]any)
	return m.updateProjectSettings(calmlens.JSON{"revision": body["revision"], "settings": merged})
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

// metadataFields is the metadata fields resource.
func (m *MockServerClient) metadataFields() calmlens.JSON {
	return calmlens.JSON{"projectId": m.options.ProjectID, "revision": m.config.revision, "fields": m.config.fields}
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
	byID := map[string]calmlens.JSON{}
	for _, value := range sent {
		field, _ := value.(map[string]any)
		byID[text(field["id"])] = field
	}
	merged := make([]calmlens.JSON, 0, len(m.config.fields)+len(sent))
	known := map[string]bool{}
	for _, field := range m.config.fields {
		id := text(field["id"])
		known[id] = true
		if replacement, ok := byID[id]; ok {
			field = replacement
		}
		merged = append(merged, field)
	}
	for _, value := range sent {
		field, _ := value.(map[string]any)
		if !known[text(field["id"])] {
			merged = append(merged, field)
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
