package calmlenstest

import (
	"maps"
	"net/url"
	"strings"

	"calmlens.com/go/calmlens"
)

// ---- Share links ----------------------------------------------------------------------------
// Links live in memory, as ShareLinks.ts keeps them. The mock serves no share pages: a link's url
// has the API's shape and opens nothing.

const (
	// shareLinksMaxPerProject and shareLinkMaxAssets are the API's limits (ShareLink.ts).
	shareLinksMaxPerProject = 1000
	shareLinkMaxAssets      = 100
	// shareLinkMaxDownloadLimit is the most downloads a link can be limited to.
	shareLinkMaxDownloadLimit = 1_000_000
	// shareLinkDefaultLifetimeMs is how long a link opens without an expiresAt.
	shareLinkDefaultLifetimeMs = 7 * 24 * 60 * 60_000
	maxSafeInteger             = 1<<53 - 1
)

var (
	shareLinkUpdateKeys = []string{"title", "message", "allowDownload", "maxDownloads", "notifyCreator", "excludeAiSafetyFlagged", "password", "expiresAt"}
	shareLinkCreateKeys = append([]string{"folderId", "includeSubfolders", "assetIds"}, shareLinkUpdateKeys...)
)

func (m *MockServerClient) findShareLink(id string) (calmlens.JSON, error) {
	link := m.shareLinks[id]
	if link == nil {
		return nil, fail(calmlens.CodeShareLinkNotFound)
	}
	return link, nil
}

// showShareLink is a stored link with its status now.
func showShareLink(link calmlens.JSON, now int64) calmlens.JSON {
	shown := maps.Clone(link)
	shown["status"] = "active"
	if expiresAt, expires := link["expiresAt"].(int64); expires && expiresAt <= now {
		shown["status"] = "expired"
	}
	return shown
}

func checkBoolean(body calmlens.JSON, key string) error {
	if value, sent := body[key]; sent {
		if _, ok := value.(bool); !ok {
			return validation("validation/invalid-type", key, value)
		}
	}
	return nil
}

// checkShareLinkSettings reads the settings a new link and an update share. Only an update takes
// null for the text and password.
func checkShareLinkSettings(body calmlens.JSON, nullable bool, settings calmlens.JSON) error {
	for _, text := range []struct {
		key  string
		most int
	}{{"title", 120}, {"message", 1000}} {
		value, sent := body[text.key]
		if !sent {
			continue
		}
		if value == nil && nullable {
			settings[text.key] = nil
			continue
		}
		trimmed, err := checkString(value, text.key, 1, text.most)
		if err != nil {
			return err
		}
		settings[text.key] = trimmed
	}
	if err := checkBoolean(body, "allowDownload"); err != nil {
		return err
	}
	if allowed, sent := body["allowDownload"]; sent {
		settings["allowDownload"] = allowed
	}
	if limit, sent := body["maxDownloads"]; sent {
		settings["maxDownloads"] = nil
		if limit != nil {
			if err := checkInteger(limit, "maxDownloads", 1, shareLinkMaxDownloadLimit); err != nil {
				return err
			}
			settings["maxDownloads"] = int64(limit.(float64))
		}
	}
	// Checked but not kept: an API key has nobody to email.
	if err := checkBoolean(body, "notifyCreator"); err != nil {
		return err
	}
	if err := checkBoolean(body, "excludeAiSafetyFlagged"); err != nil {
		return err
	}
	if excluded, sent := body["excludeAiSafetyFlagged"]; sent {
		settings["excludeAiSafetyFlagged"] = excluded
	}
	if password, sent := body["password"]; sent {
		if password != nil || !nullable {
			value, ok := password.(string)
			switch {
			case !ok:
				return validation("validation/invalid-type", "password", password)
			case utf16Length(value) < 6:
				return validation("validation/too-small", "password", value)
			case utf16Length(value) > 128:
				return validation("validation/too-big", "password", value)
			}
		}
		settings["passwordProtected"] = password != nil
	}
	if expiresAt, sent := body["expiresAt"]; sent {
		settings["expiresAt"] = nil
		if expiresAt != nil {
			if err := checkInteger(expiresAt, "expiresAt", 1, maxSafeInteger); err != nil {
				return err
			}
			settings["expiresAt"] = int64(expiresAt.(float64))
		}
	}
	return nil
}

func requireFutureExpiry(settings calmlens.JSON, now int64) error {
	if expiresAt, expires := settings["expiresAt"].(int64); expires && expiresAt <= now {
		return fail(calmlens.CodeShareLinkExpiryInvalid)
	}
	return nil
}

// listShareLinks pages the project's share links, newest first, or only a folder's with folderId.
func (m *MockServerClient) listShareLinks(q url.Values, now int64) (any, error) {
	size, err := cursorPageQuery(q, "folderId")
	if err != nil {
		return nil, err
	}
	folderID := q.Get("folderId")
	if q.Has("folderId") {
		if !folderIDPattern.MatchString(folderID) {
			return nil, validation("validation/invalid-format", "folderId", folderID)
		}
		if _, err = m.folder(folderID); err != nil {
			return nil, err
		}
	}
	items := []calmlens.JSON{}
	for _, link := range m.shareLinks {
		if folderID == "" || link["folderId"] == folderID {
			items = append(items, showShareLink(link, now))
		}
	}
	return keysetPage(items, newestFirstOrdering, q.Get("cursor"), "share-links:"+m.options.ProjectID+":"+folderID, size)
}

// checkShareLinkTarget reads what a new link shares, as the API's schema checks it.
func checkShareLinkTarget(body calmlens.JSON) (folderID string, assetIDs []any, err error) {
	if value, sent := body["folderId"]; sent {
		var ok bool
		if folderID, ok = value.(string); !ok {
			return "", nil, validation("validation/invalid-type", "folderId", value)
		}
		if !folderIDPattern.MatchString(folderID) {
			return "", nil, validation("validation/invalid-format", "folderId", folderID)
		}
	}
	if err = checkBoolean(body, "includeSubfolders"); err != nil {
		return "", nil, err
	}
	if _, sent := body["assetIds"]; sent {
		ids, err := checkAssetIDs(body, shareLinkMaxAssets)
		if err != nil {
			return "", nil, err
		}
		for _, id := range ids {
			if !containsValue(assetIDs, id) {
				assetIDs = append(assetIDs, id)
			}
		}
	}
	return folderID, assetIDs, nil
}

func containsValue(values []any, value any) bool {
	for _, held := range values {
		if held == value {
			return true
		}
	}
	return false
}

// missingShareAssets are the assets that can't be shared: unknown, in the trash, or a child, which
// is shared with its parent.
func (m *MockServerClient) missingShareAssets(ids []any) []any {
	var missing []any
	for _, id := range ids {
		asset := m.DatabaseStorage.Assets[id.(string)]
		if asset == nil || asset["projectId"] != m.options.ProjectID || asset["trashedAt"] != nil || asset["parentId"] != nil {
			missing = append(missing, id)
		}
	}
	return missing
}

// createShareLink shares one of the project's folders, or up to 100 of its assets, for seven days
// unless expiresAt says otherwise.
func (m *MockServerClient) createShareLink(body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", shareLinkCreateKeys); err != nil {
		return nil, err
	}
	folderID, assetIDs, err := checkShareLinkTarget(body)
	if err != nil {
		return nil, err
	}
	link := calmlens.JSON{
		"projectId": m.options.ProjectID, "title": nil, "message": nil, "folderId": nil, "includeSubfolders": false,
		"assetIds": nil, "allowDownload": true, "maxDownloads": nil, "notifyCreator": false, "excludeAiSafetyFlagged": false,
		"viewCount": 0, "downloadCount": 0, "lastViewedAt": nil, "passwordProtected": false,
		"expiresAt": now + shareLinkDefaultLifetimeMs, "createdAt": now, "updatedAt": now,
	}
	if err = checkShareLinkSettings(body, false, link); err != nil {
		return nil, err
	}
	if (folderID == "") == (assetIDs == nil) {
		return nil, validation("validation/invalid-value", "", body)
	}
	if folderID != "" {
		if _, err = m.folder(folderID); err != nil {
			return nil, err
		}
		link["folderId"], link["includeSubfolders"] = folderID, body["includeSubfolders"] != false
	} else {
		if missing := m.missingShareAssets(assetIDs); missing != nil {
			return nil, failWith(calmlens.CodeAssetNotFound, calmlens.JSON{"assetIds": missing})
		}
		link["assetIds"] = assetIDs
	}
	if err = requireFutureExpiry(link, now); err != nil {
		return nil, err
	}
	if len(m.shareLinks) >= shareLinksMaxPerProject {
		return nil, failWith(calmlens.CodeShareLinkLimitReached, calmlens.JSON{"limit": shareLinksMaxPerProject})
	}
	id := m.options.CreateID("shr")
	link["id"], link["url"] = id, "https://mock.calmlens.page/"+strings.TrimPrefix(id, "shr_")
	m.shareLinks[id] = link
	return showShareLink(link, now), nil
}

func (m *MockServerClient) shareLinkRoute(method, id, suffix string, body calmlens.JSON, now int64) (any, error) {
	if suffix != "" {
		return nil, errUnknownRoute
	}
	switch method {
	case "GET":
		link, err := m.findShareLink(id)
		if err != nil {
			return nil, err
		}
		return showShareLink(link, now), nil
	case "PATCH":
		return m.updateShareLink(id, body, now)
	case "DELETE":
		if _, err := m.findShareLink(id); err != nil {
			return nil, err
		}
		delete(m.shareLinks, id)
		return calmlens.JSON{}, nil
	}
	return nil, errUnknownRoute
}

// updateShareLink changes only what the body holds.
func (m *MockServerClient) updateShareLink(id string, body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", shareLinkUpdateKeys); err != nil {
		return nil, err
	}
	settings := calmlens.JSON{}
	if err := checkShareLinkSettings(body, true, settings); err != nil {
		return nil, err
	}
	link, err := m.findShareLink(id)
	if err != nil {
		return nil, err
	}
	if err = requireFutureExpiry(settings, now); err != nil {
		return nil, err
	}
	maps.Copy(link, settings)
	link["updatedAt"] = now
	return showShareLink(link, now), nil
}
