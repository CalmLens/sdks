package calmlenstest

import (
	"fmt"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"calmlens.com/go/calmlens"
)

// ---- Shared pages ----------------------------------------------------------------------------
// Pages live in memory, as SharedPages.ts keeps them. The mock serves none of them: a page's url has
// the API's shape and opens nothing, and no files arrive through it.

const (
	// The API's limits (SharedPage.ts).
	sharedPagesMaxPerProject   = 1000
	sharedPageMaxSections      = 12
	sharedPageSectionMaxAssets = 100
	sharedPageMaxAllowedEmails = 500
	// sharedPageMaxDownloadLimit is the most downloads a page can be limited to.
	sharedPageMaxDownloadLimit = 1_000_000
	// sharedPageDefaultLifetimeMs is how long a page opens without an expiresAt.
	sharedPageDefaultLifetimeMs = 7 * 24 * 60 * 60_000
	maxSafeInteger              = 1<<53 - 1
)

var (
	sharedPageKeys = []string{
		"sections", "collect", "title", "message", "slug", "coverAssetId", "allowDownload", "maxDownloads", "notifyCreator",
		"excludeAiSafetyFlagged", "allowedEmails", "allowAccessRequests", "password", "expiresAt",
	}
	sharedPageSectionKeys = []string{"title", "folderId", "includeSubfolders", "assetIds"}
	// sharedPageNullableKeys take null, and sharedPageClearableKeys only on an update.
	sharedPageNullableKeys  = []string{"collect", "maxDownloads", "allowedEmails", "expiresAt"}
	sharedPageClearableKeys = []string{"title", "message", "slug", "coverAssetId", "password"}
	// A readable address is words joined by hyphens, never one that could be a page's random address
	// or a path its host uses for something else.
	sharedPageSlug          = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
	sharedPageToken         = regexp.MustCompile(`^[0-9A-Za-z]{22}$`)
	sharedPageReservedSlugs = []string{"share-assets", "favicon", "robots", "sitemap", "well-known"}
	// sharedPageAllowedEmail is an address, or "@example.com" for everyone at a domain.
	sharedPageAllowedEmail = regexp.MustCompile(`^[^\s@,;<>"]*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)
)

func (m *MockServerClient) findSharedPage(id string) (calmlens.JSON, error) {
	page := m.sharedPages[id]
	if page == nil {
		return nil, fail(calmlens.CodeSharedPageNotFound)
	}
	return page, nil
}

// showSharedPage is a stored page with its address and status now.
func showSharedPage(page calmlens.JSON, now int64) calmlens.JSON {
	shown := maps.Clone(page)
	ending, named := page["slug"].(string)
	if !named {
		ending = strings.TrimPrefix(text(page["id"]), "shr_")
	}
	shown["url"], shown["status"] = "https://mock.calmlens.page/"+ending, "active"
	if expiresAt, expires := page["expiresAt"].(int64); expires && expiresAt <= now {
		shown["status"] = "expired"
	}
	return shown
}

// checkBoolean checks an on or off member of the object at parent (empty for the whole body).
func checkBoolean(object calmlens.JSON, key, parent string) error {
	if value, sent := object[key]; sent {
		if _, ok := value.(bool); !ok {
			return validation("validation/invalid-type", parent+key, value)
		}
	}
	return nil
}

func checkSharedPageID(value any, pattern *regexp.Regexp, path string) error {
	id, ok := value.(string)
	switch {
	case !ok:
		return validation("validation/invalid-type", path, value)
	case !pattern.MatchString(id):
		return validation("validation/invalid-format", path, value)
	}
	return nil
}

func checkSharedPageList(value any, path string, most int) ([]any, error) {
	list, ok := value.([]any)
	switch {
	case !ok:
		return nil, validation("validation/invalid-type", path, value)
	case len(list) > most:
		return nil, validation("validation/too-big", path, value)
	}
	return list, nil
}

// checkSharedPageSection reads a section, which shows a folder or assets, never both or neither.
func checkSharedPageSection(value any, path string) (calmlens.JSON, error) {
	section, err := checkObject(value, path)
	if err != nil {
		return nil, err
	}
	read := calmlens.JSON{"title": nil, "folderId": nil, "includeSubfolders": false, "assetIds": nil}
	if section["title"] != nil {
		if read["title"], err = checkString(section["title"], path+".title", 1, 120); err != nil {
			return nil, err
		}
	}
	if section["folderId"] != nil {
		if err = checkSharedPageID(section["folderId"], folderIDPattern, path+".folderId"); err != nil {
			return nil, err
		}
		read["folderId"], read["includeSubfolders"] = section["folderId"], section["includeSubfolders"] != false
	}
	if err = checkBoolean(section, "includeSubfolders", path+"."); err != nil {
		return nil, err
	}
	if section["assetIds"] != nil {
		if read["assetIds"], err = checkSharedPageAssets(section["assetIds"], path+".assetIds"); err != nil {
			return nil, err
		}
	}
	if err = rejectUnknownKeys(section, path, sharedPageSectionKeys); err != nil {
		return nil, err
	}
	if (section["folderId"] == nil) == (section["assetIds"] == nil) {
		return nil, validation("validation/invalid-value", path, section)
	}
	return read, nil
}

// checkSharedPageAssets reads a section's assets, each once.
func checkSharedPageAssets(value any, path string) ([]any, error) {
	ids, err := checkSharedPageList(value, path, sharedPageSectionMaxAssets)
	if err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return nil, validation("validation/too-small", path, ids)
	}
	var named []any
	for index, id := range ids {
		if err = checkSharedPageID(id, assetIDPattern, fmt.Sprintf("%s.%d", path, index)); err != nil {
			return nil, err
		}
		if !slices.Contains(named, id) {
			named = append(named, id)
		}
	}
	return named, nil
}

func checkSharedPageSections(value any) ([]any, error) {
	list, err := checkSharedPageList(value, "sections", sharedPageMaxSections)
	if err != nil {
		return nil, err
	}
	sections := make([]any, len(list))
	for index, section := range list {
		if sections[index], err = checkSharedPageSection(section, fmt.Sprintf("sections.%d", index)); err != nil {
			return nil, err
		}
	}
	return sections, nil
}

func checkSharedPageCollection(value any) (calmlens.JSON, error) {
	collect, err := checkObject(value, "collect")
	if err != nil {
		return nil, err
	}
	if collect["folderId"] != nil {
		if err = checkSharedPageID(collect["folderId"], folderIDPattern, "collect.folderId"); err != nil {
			return nil, err
		}
	}
	if err = rejectUnknownKeys(collect, "collect", []string{"folderId"}); err != nil {
		return nil, err
	}
	return calmlens.JSON{"folderId": collect["folderId"]}, nil
}

func checkSharedPageSlug(value any) (string, error) {
	given, ok := value.(string)
	if !ok {
		return "", validation("validation/invalid-type", "slug", value)
	}
	slug := strings.ToLower(strings.TrimSpace(given))
	if len(slug) < 3 || len(slug) > 60 || !sharedPageSlug.MatchString(slug) || sharedPageToken.MatchString(slug) ||
		slices.Contains(sharedPageReservedSlugs, slug) {
		return "", validation("validation/invalid-value", "slug", slug)
	}
	return slug, nil
}

// checkSharedPageEmails reads who may open a page, each once.
func checkSharedPageEmails(value any) ([]any, error) {
	list, err := checkSharedPageList(value, "allowedEmails", sharedPageMaxAllowedEmails)
	if err != nil {
		return nil, err
	}
	entries := []any{}
	for index, item := range list {
		path := fmt.Sprintf("allowedEmails.%d", index)
		email, ok := item.(string)
		if !ok {
			return nil, validation("validation/invalid-type", path, item)
		}
		entry := strings.ToLower(strings.TrimSpace(email))
		if utf16Length(entry) > 254 || !sharedPageAllowedEmail.MatchString(entry) {
			return nil, validation("validation/invalid-value", path, entry)
		}
		if !slices.Contains(entries, any(entry)) {
			entries = append(entries, entry)
		}
	}
	return entries, nil
}

func checkSharedPagePassword(password any) error {
	value, ok := password.(string)
	switch {
	case !ok:
		return validation("validation/invalid-type", "password", password)
	case utf16Length(value) < 6:
		return validation("validation/too-small", "password", value)
	case utf16Length(value) > 128:
		return validation("validation/too-big", "password", value)
	}
	return nil
}

func checkSharedPageField(body calmlens.JSON, key string) (any, error) {
	value := body[key]
	switch key {
	case "sections":
		return checkSharedPageSections(value)
	case "collect":
		return checkSharedPageCollection(value)
	case "title":
		return checkString(value, key, 1, 120)
	case "message":
		return checkString(value, key, 1, 1000)
	case "slug":
		return checkSharedPageSlug(value)
	case "coverAssetId":
		return value, checkSharedPageID(value, assetIDPattern, key)
	case "allowedEmails":
		return checkSharedPageEmails(value)
	case "password":
		return value, checkSharedPagePassword(value)
	case "maxDownloads", "expiresAt":
		most := float64(maxSafeInteger)
		if key == "maxDownloads" {
			most = sharedPageMaxDownloadLimit
		}
		if err := checkInteger(value, key, 1, most); err != nil {
			return nil, err
		}
		return int64(value.(float64)), nil
	}
	return value, checkBoolean(body, key, "")
}

// checkSharedPageBody reads the settings a body holds, as a page keeps them. Only an update takes
// null to clear the text, cover and password.
func checkSharedPageBody(body calmlens.JSON, update bool) (calmlens.JSON, error) {
	if err := rejectUnknownKeys(body, "", sharedPageKeys); err != nil {
		return nil, err
	}
	settings := calmlens.JSON{}
	for _, key := range sharedPageKeys {
		value, sent := body[key]
		if !sent {
			continue
		}
		clears := value == nil && (slices.Contains(sharedPageNullableKeys, key) || update && slices.Contains(sharedPageClearableKeys, key))
		if clears {
			settings[key] = nil
			continue
		}
		read, err := checkSharedPageField(body, key)
		if err != nil {
			return nil, err
		}
		settings[key] = read
	}
	if password, sent := settings["password"]; sent {
		settings["passwordProtected"] = password != nil
	}
	delete(settings, "password")
	// Checked but not kept: an API key has nobody to email.
	delete(settings, "notifyCreator")
	return settings, nil
}

// sharedAsset is one of the project's assets that a page can show, or nil: not a child asset, nor in
// the trash.
func (m *MockServerClient) sharedAsset(id string) calmlens.JSON {
	asset := m.DatabaseStorage.Assets[id]
	if asset == nil || asset["projectId"] != m.options.ProjectID || asset["trashedAt"] != nil || asset["parentId"] != nil {
		return nil
	}
	return asset
}

// sharedPageContent is every folder, and every asset, that sections show.
func sharedPageContent(sections any) (folders, assets []any) {
	list, _ := sections.([]any)
	for _, item := range list {
		section := item.(calmlens.JSON)
		if section["folderId"] != nil {
			folders = append(folders, section["folderId"])
		}
		ids, _ := section["assetIds"].([]any)
		for _, id := range ids {
			if !slices.Contains(assets, id) {
				assets = append(assets, id)
			}
		}
	}
	return folders, assets
}

// checkSharedPageContent refuses folders and assets the project doesn't have, unless the page showed
// them already.
func (m *MockServerClient) checkSharedPageContent(page, settings calmlens.JSON) error {
	folders, assets := sharedPageContent(settings["sections"])
	keptFolders, keptAssets := sharedPageContent(page["sections"])
	for _, id := range folders {
		if !slices.Contains(keptFolders, id) {
			if _, err := m.folder(text(id)); err != nil {
				return err
			}
		}
	}
	var missing []any
	for _, id := range assets {
		if !slices.Contains(keptAssets, id) && m.sharedAsset(text(id)) == nil {
			missing = append(missing, id)
		}
	}
	if missing == nil && settings["coverAssetId"] != nil && settings["coverAssetId"] != page["coverAssetId"] {
		if cover := m.sharedAsset(text(settings["coverAssetId"])); cover == nil || cover["type"] != "image" {
			missing = []any{settings["coverAssetId"]}
		}
	}
	if missing != nil {
		return failWith(calmlens.CodeAssetNotFound, calmlens.JSON{"assetIds": missing})
	}
	return nil
}

// putSharedPage keeps page with settings, in the order the API checks them.
func (m *MockServerClient) putSharedPage(page, settings calmlens.JSON, now int64) (any, error) {
	if err := m.checkSharedPageContent(page, settings); err != nil {
		return nil, err
	}
	if expiresAt, expires := settings["expiresAt"].(int64); expires && expiresAt <= now {
		return nil, fail(calmlens.CodeSharedPageExpiryInvalid)
	}
	id := text(page["id"])
	updated := maps.Clone(page)
	maps.Copy(updated, settings)
	if sections, _ := updated["sections"].([]any); len(sections) == 0 && updated["collect"] == nil {
		return nil, fail(calmlens.CodeSharedPageEmpty)
	}
	if m.sharedPages[id] == nil && len(m.sharedPages) >= sharedPagesMaxPerProject {
		return nil, failWith(calmlens.CodeSharedPageLimitReached, calmlens.JSON{"limit": sharedPagesMaxPerProject})
	}
	for _, other := range m.sharedPages {
		if settings["slug"] != nil && other["slug"] == settings["slug"] && other["id"] != page["id"] {
			return nil, failWith(calmlens.CodeSharedPageSlugTaken, calmlens.JSON{"slug": settings["slug"]})
		}
	}
	if collect, _ := settings["collect"].(calmlens.JSON); collect != nil {
		if collect["folderId"] != nil {
			// Files come through an uploader, which refuses a folder the project doesn't have.
			if _, err := m.folder(text(collect["folderId"])); err != nil {
				return nil, fail(calmlens.CodeUploaderInvalidFolder)
			}
		}
		collection := calmlens.JSON{"fileCount": 0, "lastFileAt": nil}
		if kept, _ := page["collect"].(calmlens.JSON); kept != nil {
			maps.Copy(collection, kept)
		}
		maps.Copy(collection, collect)
		updated["collect"] = collection
	}
	updated["updatedAt"] = now
	m.sharedPages[id] = updated
	return showSharedPage(updated, now), nil
}

// listSharedPages pages the project's shared pages, newest first, or only those showing folderId.
func (m *MockServerClient) listSharedPages(q url.Values, now int64) (any, error) {
	size, err := cursorPageQuery(q, "folderId")
	if err != nil {
		return nil, err
	}
	folderID := q.Get("folderId")
	if q.Has("folderId") {
		if err = checkSharedPageID(folderID, folderIDPattern, "folderId"); err != nil {
			return nil, err
		}
		if _, err = m.folder(folderID); err != nil {
			return nil, err
		}
	}
	items := []calmlens.JSON{}
	for _, page := range m.sharedPages {
		if folders, _ := sharedPageContent(page["sections"]); folderID == "" || slices.Contains(folders, any(folderID)) {
			items = append(items, showSharedPage(page, now))
		}
	}
	return keysetPage(items, newestFirstOrdering, q.Get("cursor"), "shared-pages:"+m.options.ProjectID+":"+folderID, size)
}

// createSharedPage makes a page that shows folders and assets, collects files, or both, for seven
// days unless expiresAt says otherwise.
func (m *MockServerClient) createSharedPage(body calmlens.JSON, now int64) (any, error) {
	settings, err := checkSharedPageBody(body, false)
	if err != nil {
		return nil, err
	}
	return m.putSharedPage(calmlens.JSON{
		"id": m.options.CreateID("shr"), "projectId": m.options.ProjectID, "slug": nil, "title": nil, "message": nil,
		"coverAssetId": nil, "sections": []any{}, "collect": nil, "allowDownload": true, "maxDownloads": nil,
		"notifyCreator": false, "excludeAiSafetyFlagged": false, "allowedEmails": nil, "allowAccessRequests": false,
		"viewCount": 0, "downloadCount": 0, "lastViewedAt": nil, "passwordProtected": false,
		"expiresAt": now + sharedPageDefaultLifetimeMs, "createdAt": now,
	}, settings, now)
}

func (m *MockServerClient) sharedPageRoute(method, id, suffix string, body calmlens.JSON, now int64) (any, error) {
	if suffix != "" {
		return nil, errUnknownRoute
	}
	switch method {
	case "GET":
		link, err := m.findSharedPage(id)
		if err != nil {
			return nil, err
		}
		return showSharedPage(link, now), nil
	case "PATCH":
		return m.updateSharedPage(id, body, now)
	case "DELETE":
		if _, err := m.findSharedPage(id); err != nil {
			return nil, err
		}
		delete(m.sharedPages, id)
		return calmlens.JSON{}, nil
	}
	return nil, errUnknownRoute
}

// updateSharedPage changes only what the body holds.
func (m *MockServerClient) updateSharedPage(id string, body calmlens.JSON, now int64) (any, error) {
	settings, err := checkSharedPageBody(body, true)
	if err != nil {
		return nil, err
	}
	page, err := m.findSharedPage(id)
	if err != nil {
		return nil, err
	}
	return m.putSharedPage(page, settings, now)
}
