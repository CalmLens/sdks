package calmlenstest

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf16"

	"calmlens.com/go/calmlens"
)

// ---- Sites and comments ---------------------------------------------------------------------
// Sites, threads, comments and commenters live in DatabaseStorage, as the API keeps them in
// CommentModel.ts. Comments come only from imports: the mock has no comments widget. Counts
// (commentCount, replyCount, publishedComments) are counted when read; a comment counts when
// readers can see it (published or limited). Imports ignore classify and record no likes.

const (
	// sitesMaxPerProject and siteOriginsMax are the API's limits (Site.ts).
	sitesMaxPerProject = 50
	siteOriginsMax     = 20
	// The longest site origin, page URL, thread title, thread key, import ID, commenter name and
	// comment body the API takes (Site.ts, Comments.ts), in UTF-16 code units.
	siteOriginMaxLength    = 253
	httpURLMaxLength       = 2048
	threadTitleMaxLength   = 300
	threadKeyMaxLength     = 256
	importIDMaxLength      = 256
	commenterNameMaxLength = 64
	commentBodyMaxLength   = 5000
	commentAttachmentsMax  = 4
	commentImportMaxLines  = 1000
	// commentImportEarliestCreatedAt is the earliest time an imported comment may have (1990), and
	// commentImportClockSkewMS how far ahead of the clock it may be (Comments.ts).
	commentImportEarliestCreatedAt = 631152000000
	commentImportClockSkewMS       = 24 * 60 * 60 * 1000
	commenterEmailMaxLength        = 320
	themeFontMaxLength             = 100
)

var (
	siteOrigin       = regexp.MustCompile(`^(?:https?://(?:[a-z0-9.-]+(?::\d{1,5})?|(?:localhost|127\.0\.0\.1):\*)|(?:capacitor|ionic|tauri)://[a-z0-9.-]+)$`)
	httpURLStart     = regexp.MustCompile(`^https?://`)
	hexColor         = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	emailAddress     = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
	commentThreadID  = regexp.MustCompile(`^cthr_[0-9A-Za-z]{20}$`)
	commenterIDValue = regexp.MustCompile(`^cmtr_[0-9A-Za-z]{20}$`)

	commentPremoderations = []string{"off", "new-commenters", "all"}
	siteHumanChecks       = []string{"off", "invisible", "always"}
	commentSorts          = []string{"newest", "oldest", "top"}
	commentStatuses       = []string{"published", "limited", "pending", "removed", "deleted"}
	siteThemeColors       = []string{"primary", "background", "surface"}
	commentSettingKeys    = []string{"enabled", "signIn", "premoderation", "newCommenterComments", "sort", "reactions", "replyEmails", "avatarUploads", "attachments", "closeAfterDays", "branding"}
	siteThemeKeys         = []string{"colorScheme", "primary", "background", "surface", "radius", "fontFamily"}
	// newestFirstOrdering is every comments list's order: createdAt, then ID, newest first.
	newestFirstOrdering = []sortRule{{Field: "createdAt", Direction: sortDescending}, {Field: "id", Direction: sortDescending}}
)

// defaultCommentSettings are a new site's comments settings (DEFAULT_COMMENT_SETTINGS).
func defaultCommentSettings() calmlens.JSON {
	return calmlens.JSON{
		"enabled": true, "signIn": calmlens.JSON{"sso": true, "email": true}, "premoderation": "off",
		"newCommenterComments": 3, "sort": "newest", "reactions": true, "replyEmails": true, "avatarUploads": true, "attachments": false, "closeAfterDays": nil,
		"branding": true,
	}
}

// resolveCommentSettings merges settings over base (resolveCommentSettings in Site.ts): signIn
// merges key by key.
func resolveCommentSettings(settings, base calmlens.JSON) calmlens.JSON {
	resolved := maps.Clone(base)
	maps.Copy(resolved, settings)
	merged := maps.Clone(asJSON(base["signIn"]))
	maps.Copy(merged, asJSON(settings["signIn"]))
	resolved["signIn"] = merged
	return resolved
}

// defaultSiteTheme is a new site's theme (DEFAULT_SITE_THEME).
func defaultSiteTheme() calmlens.JSON {
	return calmlens.JSON{"colorScheme": "auto", "primary": nil, "background": nil, "surface": nil, "radius": nil, "fontFamily": nil}
}

// resolveSiteTheme merges theme values over base (resolveSiteTheme in SiteTheme.ts).
func resolveSiteTheme(theme, base calmlens.JSON) calmlens.JSON {
	resolved := maps.Clone(base)
	maps.Copy(resolved, theme)
	return resolved
}

// isVisibleComment is whether readers can see a comment, so it counts.
func isVisibleComment(comment calmlens.JSON) bool {
	return comment["status"] == "published" || comment["status"] == "limited"
}

// utf16Length is a string's length as JavaScript counts it.
func utf16Length(value string) int { return len(utf16.Encode([]rune(value))) }

// rejectUnknownKeys is a strict schema's check: the first key (in order) it doesn't take is
// validation/unknown-field at path.
func rejectUnknownKeys(body map[string]any, path string, keys []string) error {
	for _, key := range slices.Sorted(maps.Keys(body)) {
		if !contains(keys, key) {
			return unknownField(path, key)
		}
	}
	return nil
}

func checkObject(value any, path string) (calmlens.JSON, error) {
	object, ok := value.(map[string]any)
	if !ok {
		return nil, validation("validation/invalid-type", path, value)
	}
	return object, nil
}

func checkEnum(value any, path string, values []string) error {
	if text, ok := value.(string); !ok || !contains(values, text) {
		return validation("validation/invalid-value", path, value)
	}
	return nil
}

// checkString checks a string the schema trims, of min to max characters, returning it trimmed.
func checkString(value any, path string, low, high int) (string, error) {
	text, ok := value.(string)
	if !ok {
		return "", validation("validation/invalid-type", path, value)
	}
	trimmed := strings.TrimSpace(text)
	switch {
	case utf16Length(trimmed) < low:
		return "", validation("validation/too-small", path, trimmed)
	case utf16Length(trimmed) > high:
		return "", validation("validation/too-big", path, trimmed)
	}
	return trimmed, nil
}

// checkInteger checks an integer field of low to high.
func checkInteger(value any, path string, low, high float64) error {
	if !isInteger(value) {
		return validation("validation/invalid-type", path, value)
	}
	switch n := value.(float64); {
	case n < low:
		return validation("validation/too-small", path, n)
	case n > high:
		return validation("validation/too-big", path, n)
	}
	return nil
}

// checkSiteOrigins checks a site's origins: up to 20, each trimmed and lowercased, a scheme and
// host with no path. An http or https origin may have a port, localhost and 127.0.0.1 may take
// any port with ":*", and an app's capacitor://, ionic:// or tauri:// origin has none.
func checkSiteOrigins(value any) ([]any, error) {
	origins, ok := value.([]any)
	if !ok {
		return nil, validation("validation/invalid-type", "origins", value)
	}
	checked := make([]any, len(origins))
	for i, origin := range origins {
		path := "origins." + strconv.Itoa(i)
		text, ok := origin.(string)
		if !ok {
			return nil, validation("validation/invalid-type", path, origin)
		}
		normalized := strings.ToLower(strings.TrimSpace(text))
		if utf16Length(normalized) > siteOriginMaxLength {
			return nil, validation("validation/too-big", path, normalized)
		}
		if !siteOrigin.MatchString(normalized) {
			return nil, validation("validation/invalid-format", path, normalized)
		}
		checked[i] = normalized
	}
	if len(checked) > siteOriginsMax {
		return nil, validation("validation/too-big", "origins", value)
	}
	return checked, nil
}

// checkHTTPURL checks an http or https URL of up to 2,048 characters, or null.
func checkHTTPURL(value any, path string) (any, error) {
	if value == nil {
		return nil, nil
	}
	text, ok := value.(string)
	if !ok {
		return nil, validation("validation/invalid-type", path, value)
	}
	trimmed := strings.TrimSpace(text)
	if utf16Length(trimmed) > httpURLMaxLength {
		return nil, validation("validation/too-big", path, trimmed)
	}
	if !httpURLStart.MatchString(trimmed) {
		return nil, validation("validation/invalid-format", path, trimmed)
	}
	return trimmed, nil
}

// checkThreadTitle checks a thread title of up to 300 characters, or null.
func checkThreadTitle(value any, path string) (any, error) {
	if value == nil {
		return nil, nil
	}
	return checkString(value, path, 0, threadTitleMaxLength)
}

// checkCommentSettings checks comments settings to change, as COMMENT_SETTINGS_UPDATE_SCHEMA
// reads them: every key optional, signIn a whole object of its own. It returns the
// settings as the API reads them (colors and the font trimmed), nil when left out.
func checkCommentSettings(value any, path string) (calmlens.JSON, error) {
	if value == absent {
		return nil, nil
	}
	settings, err := checkObject(value, path)
	if err != nil {
		return nil, err
	}
	if err = rejectUnknownKeys(settings, path, commentSettingKeys); err != nil {
		return nil, err
	}
	checked := maps.Clone(settings)
	for _, key := range []string{"enabled", "reactions", "replyEmails", "avatarUploads", "attachments", "branding"} {
		if setting, ok := settings[key]; ok {
			if _, isBool := setting.(bool); !isBool {
				return nil, validation("validation/invalid-type", path+"."+key, setting)
			}
		}
	}
	if value, ok := settings["signIn"]; ok {
		signIn, err := checkObject(value, path+".signIn")
		if err != nil {
			return nil, err
		}
		if err = rejectUnknownKeys(signIn, path+".signIn", []string{"sso", "email"}); err != nil {
			return nil, err
		}
		for _, key := range []string{"sso", "email"} {
			if _, isBool := signIn[key].(bool); !isBool {
				return nil, validation("validation/invalid-type", path+".signIn."+key, field(signIn, key))
			}
		}
	}
	if value, ok := settings["premoderation"]; ok {
		if err := checkEnum(value, path+".premoderation", commentPremoderations); err != nil {
			return nil, err
		}
	}
	if value, ok := settings["newCommenterComments"]; ok {
		if err := checkInteger(value, path+".newCommenterComments", 1, 50); err != nil {
			return nil, err
		}
	}
	if value, ok := settings["sort"]; ok {
		if err := checkEnum(value, path+".sort", commentSorts); err != nil {
			return nil, err
		}
	}
	if value, ok := settings["closeAfterDays"]; ok && value != nil {
		if err := checkInteger(value, path+".closeAfterDays", 1, 3650); err != nil {
			return nil, err
		}
	}
	return checked, nil
}

// checkSiteTheme checks theme values to change, as SITE_THEME_UPDATE_SCHEMA reads them: every
// key optional. It returns them as the API reads them (colors and the font trimmed), nil when
// left out.
func checkSiteTheme(value any, path string) (calmlens.JSON, error) {
	if value == absent {
		return nil, nil
	}
	theme, err := checkObject(value, path)
	if err != nil {
		return nil, err
	}
	if err = rejectUnknownKeys(theme, path, siteThemeKeys); err != nil {
		return nil, err
	}
	if scheme, ok := theme["colorScheme"]; ok {
		if err = checkEnum(scheme, path+".colorScheme", []string{"auto", "light", "dark"}); err != nil {
			return nil, err
		}
	}
	checked := maps.Clone(theme)
	for _, key := range siteThemeColors {
		color := field(theme, key)
		if color == nil || color == absent {
			continue
		}
		text, ok := color.(string)
		if !ok {
			return nil, validation("validation/invalid-type", path+"."+key, color)
		}
		if !hexColor.MatchString(strings.TrimSpace(text)) {
			return nil, validation("validation/invalid-format", path+"."+key, strings.TrimSpace(text))
		}
		checked[key] = strings.TrimSpace(text)
	}
	if radius := field(theme, "radius"); radius != nil && radius != absent {
		if err = checkInteger(radius, path+".radius", 0, 24); err != nil {
			return nil, err
		}
	}
	if font := field(theme, "fontFamily"); font != nil && font != absent {
		// The API also refuses a family missing from Google Fonts; the mock takes any name.
		trimmed, err := checkString(font, path+".fontFamily", 1, themeFontMaxLength)
		if err != nil {
			return nil, err
		}
		checked["fontFamily"] = trimmed
	}
	return checked, nil
}

// importLine is an import line as COMMENT_IMPORT_LINE_SCHEMA reads it.
type importLine struct {
	id, parentID, key, body, status string
	url, title                      any
	authorID, name                  string // authorID is empty for an author with only an email
	email                           any
	createdAt                       int64
}

func checkSourceID(value any, path string) (string, error) {
	text, ok := value.(string)
	switch {
	case !ok:
		return "", validation("validation/invalid-type", path, value)
	case text == "":
		return "", validation("validation/too-small", path, text)
	case utf16Length(text) > importIDMaxLength:
		return "", validation("validation/too-big", path, text)
	}
	return text, nil
}

// checkImportLines checks an import's lines, as COMMENT_IMPORT_BODY_SCHEMA reads them: 1 to
// 1,000.
func checkImportLines(value any, now int64) ([]importLine, error) {
	lines, ok := value.([]any)
	switch {
	case !ok:
		return nil, validation("validation/invalid-type", "comments", value)
	case len(lines) < 1:
		return nil, validation("validation/too-small", "comments", value)
	case len(lines) > commentImportMaxLines:
		return nil, validation("validation/too-big", "comments", value)
	}
	checked := make([]importLine, len(lines))
	for i, value := range lines {
		path := "comments." + strconv.Itoa(i)
		line, err := checkObject(value, path)
		if err != nil {
			return nil, err
		}
		if err = rejectUnknownKeys(line, path, []string{"id", "parentId", "thread", "author", "body", "attachments", "createdAt", "status"}); err != nil {
			return nil, err
		}
		var result importLine
		if result.id, err = checkSourceID(field(line, "id"), path+".id"); err != nil {
			return nil, err
		}
		// The mock fetches and moderates no attachments, so it only checks them.
		if attachments, ok := line["attachments"]; ok {
			list, isSlice := attachments.([]any)
			if !isSlice {
				return nil, validation("validation/invalid-type", path+".attachments", attachments)
			}
			if len(list) > commentAttachmentsMax {
				return nil, validation("validation/too-big", path+".attachments", attachments)
			}
			for at, attachment := range list {
				entryPath := path + ".attachments." + strconv.Itoa(at)
				entry, err := checkObject(attachment, entryPath)
				if err != nil {
					return nil, err
				}
				if err = rejectUnknownKeys(entry, entryPath, []string{"url"}); err != nil {
					return nil, err
				}
				urlValue := field(entry, "url")
				if urlValue == absent || urlValue == nil {
					return nil, validation("validation/invalid-type", entryPath+".url", urlValue)
				}
				if _, err = checkHTTPURL(urlValue, entryPath+".url"); err != nil {
					return nil, err
				}
			}
		}
		if parent := line["parentId"]; parent != nil {
			if result.parentID, err = checkSourceID(parent, path+".parentId"); err != nil {
				return nil, err
			}
		}
		thread, err := checkObject(field(line, "thread"), path+".thread")
		if err != nil {
			return nil, err
		}
		if err = rejectUnknownKeys(thread, path+".thread", []string{"key", "url", "title"}); err != nil {
			return nil, err
		}
		if result.key, err = checkString(field(thread, "key"), path+".thread.key", 1, threadKeyMaxLength); err != nil {
			return nil, err
		}
		if result.url, err = checkHTTPURL(thread["url"], path+".thread.url"); err != nil {
			return nil, err
		}
		if result.title, err = checkThreadTitle(thread["title"], path+".thread.title"); err != nil {
			return nil, err
		}
		author, err := checkObject(field(line, "author"), path+".author")
		if err != nil {
			return nil, err
		}
		if err = rejectUnknownKeys(author, path+".author", []string{"id", "name", "email"}); err != nil {
			return nil, err
		}
		if id := author["id"]; id != nil {
			if result.authorID, err = checkSourceID(id, path+".author.id"); err != nil {
				return nil, err
			}
		}
		if result.name, err = checkString(field(author, "name"), path+".author.name", 0, commenterNameMaxLength); err != nil {
			return nil, err
		}
		if email := author["email"]; email != nil {
			trimmed, err := checkString(email, path+".author.email", 0, commenterEmailMaxLength)
			if err != nil {
				return nil, err
			}
			lowered := strings.ToLower(trimmed)
			if !emailAddress.MatchString(lowered) {
				return nil, validation("validation/invalid-format", path+".author.email", lowered)
			}
			result.email = lowered
		}
		if result.authorID == "" && result.email == nil {
			return nil, validation("validation/invalid-value", path+".author.id", author)
		}
		body, isText := line["body"].(string)
		if !isText {
			return nil, validation("validation/invalid-type", path+".body", field(line, "body"))
		}
		if utf16Length(body) > commentBodyMaxLength {
			return nil, validation("validation/too-big", path+".body", body)
		}
		result.body = body
		if !isInteger(line["createdAt"]) {
			return nil, validation("validation/invalid-type", path+".createdAt", field(line, "createdAt"))
		}
		result.createdAt = int64(line["createdAt"].(float64))
		if result.createdAt < commentImportEarliestCreatedAt {
			return nil, validation("validation/too-small", path+".createdAt", line["createdAt"])
		}
		if result.createdAt > now+commentImportClockSkewMS {
			return nil, validation("validation/invalid-value", path+".createdAt", line["createdAt"])
		}
		status := any("published")
		if value, ok := line["status"]; ok {
			status = value
		}
		if err = checkEnum(status, path+".status", []string{"published", "removed", "deleted"}); err != nil {
			return nil, err
		}
		result.status = status.(string)
		checked[i] = result
	}
	return checked, nil
}

// cursorPageQuery checks a comments list's query: only cursor, pageSize and filters, and the page
// size.
func cursorPageQuery(q url.Values, filters ...string) (int, error) {
	for _, key := range slices.Sorted(maps.Keys(q)) {
		if key != "cursor" && key != "pageSize" && !contains(filters, key) {
			return 0, unknownField("", key)
		}
	}
	return intRange(q, "pageSize", defaultPageSize, 1, maxPageSize)
}

func (m *MockServerClient) findSite(id string) (calmlens.JSON, error) {
	site := m.DatabaseStorage.Sites[id]
	if site == nil || site["projectId"] != m.options.ProjectID {
		return nil, fail(calmlens.CodeSiteNotFound)
	}
	return site, nil
}

func (m *MockServerClient) findCommentThread(id string) (calmlens.JSON, error) {
	thread := m.DatabaseStorage.CommentThreads[id]
	if thread == nil || thread["projectId"] != m.options.ProjectID {
		return nil, fail(calmlens.CodeCommentThreadNotFound)
	}
	return thread, nil
}

func (m *MockServerClient) findComment(id string) (calmlens.JSON, error) {
	comment := m.DatabaseStorage.Comments[id]
	if comment == nil || m.DatabaseStorage.Sites[text(comment["siteId"])] == nil {
		return nil, fail(calmlens.CodeCommentNotFound)
	}
	return comment, nil
}

// listSites pages the project's sites, newest first.
func (m *MockServerClient) listSites(q url.Values) (any, error) {
	size, err := cursorPageQuery(q)
	if err != nil {
		return nil, err
	}
	items := []calmlens.JSON{}
	for _, site := range m.DatabaseStorage.Sites {
		if site["projectId"] == m.options.ProjectID {
			items = append(items, site)
		}
	}
	return keysetPage(items, newestFirstOrdering, q.Get("cursor"), "sites:"+m.options.ProjectID, size)
}

// createSite creates a site like the API: the 51st site is site/limit-reached.
func (m *MockServerClient) createSite(body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"name", "origins", "defaultFolderId", "comments", "theme", "humanCheck", "nativeApps"}); err != nil {
		return nil, err
	}
	name, err := saneName("name", field(body, "name"))
	if err != nil {
		return nil, err
	}
	origins, err := checkSiteOrigins(field(body, "origins"))
	if err != nil {
		return nil, err
	}
	defaultFolderID, err := m.siteDefaultFolder(body["defaultFolderId"])
	if err != nil {
		return nil, err
	}
	comments, err := checkCommentSettings(field(body, "comments"), "comments")
	if err != nil {
		return nil, err
	}
	theme, err := checkSiteTheme(field(body, "theme"), "theme")
	if err != nil {
		return nil, err
	}
	humanCheck, hasHumanCheck := body["humanCheck"]
	if hasHumanCheck {
		if err := checkEnum(humanCheck, "humanCheck", siteHumanChecks); err != nil {
			return nil, err
		}
	} else {
		humanCheck = "invisible"
	}
	nativeApps, hasNativeApps := body["nativeApps"]
	if hasNativeApps {
		if _, ok := nativeApps.(bool); !ok {
			return nil, validation("validation/invalid-type", "nativeApps", nativeApps)
		}
	} else {
		nativeApps = false
	}
	count := 0
	for _, site := range m.DatabaseStorage.Sites {
		if site["projectId"] == m.options.ProjectID {
			count++
		}
	}
	if count >= sitesMaxPerProject {
		return nil, fail(calmlens.CodeSiteLimitReached)
	}
	site := calmlens.JSON{
		"id": m.options.CreateID("site"), "projectId": m.options.ProjectID, "name": name, "origins": origins,
		"defaultFolderId": defaultFolderID, "humanCheck": humanCheck, "nativeApps": nativeApps, "comments": resolveCommentSettings(comments, defaultCommentSettings()),
		"theme": resolveSiteTheme(theme, defaultSiteTheme()),
		// The mock makes no avatar or attachment uploader: its commenters never have pictures or attachments.
		"avatarUploaderId": nil, "attachmentUploaderId": nil, "createdAt": now, "updatedAt": now, "revision": int64(1),
	}
	m.DatabaseStorage.Sites[text(site["id"])] = site
	return site, nil
}

// siteDefaultFolder checks a site's defaultFolderId: null or absent, or one of the project's
// folders.
func (m *MockServerClient) siteDefaultFolder(value any) (any, error) {
	if value == nil {
		return nil, nil
	}
	id, isText := value.(string)
	if !isText {
		return nil, validation("validation/invalid-type", "defaultFolderId", value)
	}
	if _, err := m.folder(id); err != nil {
		return nil, err
	}
	return id, nil
}

func (m *MockServerClient) siteRoute(method, id, suffix string, body calmlens.JSON, q url.Values, now int64) (any, error) {
	switch {
	case method == "GET" && suffix == "":
		return m.findSite(id)
	case method == "PATCH" && suffix == "":
		return m.updateSite(id, body, now)
	case method == "DELETE" && suffix == "":
		return m.deleteSite(id)
	case method == "POST" && suffix == "comment-imports":
		return m.importComments(id, body, now)
	case method == "POST" && suffix == "picker-tokens":
		return m.createPickerToken(id, body, now)
	case method == "GET" && suffix == "comment-threads":
		return m.listCommentThreads(id, q)
	case method == "GET" && suffix == "comments":
		return m.listComments(id, q)
	}
	return nil, errUnknownRoute
}

// updateSite changes a site like the API: a revision other than the site's is site/changed, and
// comments and theme change only the values they hold, signIn included.
func (m *MockServerClient) updateSite(id string, body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"name", "origins", "defaultFolderId", "comments", "theme", "humanCheck", "nativeApps", "revision"}); err != nil {
		return nil, err
	}
	var name string
	var origins []any
	var err error
	if value, ok := body["name"]; ok {
		if name, err = saneName("name", value); err != nil {
			return nil, err
		}
	}
	if value, ok := body["origins"]; ok {
		if origins, err = checkSiteOrigins(value); err != nil {
			return nil, err
		}
	}
	defaultFolderID, err := m.siteDefaultFolder(body["defaultFolderId"])
	if err != nil {
		return nil, err
	}
	comments, err := checkCommentSettings(field(body, "comments"), "comments")
	if err != nil {
		return nil, err
	}
	theme, err := checkSiteTheme(field(body, "theme"), "theme")
	if err != nil {
		return nil, err
	}
	humanCheck, hasHumanCheck := body["humanCheck"]
	if hasHumanCheck {
		if err := checkEnum(humanCheck, "humanCheck", siteHumanChecks); err != nil {
			return nil, err
		}
	}
	nativeApps, hasNativeApps := body["nativeApps"]
	if _, ok := nativeApps.(bool); hasNativeApps && !ok {
		return nil, validation("validation/invalid-type", "nativeApps", nativeApps)
	}
	revision, hasRevision := body["revision"]
	if hasRevision && !isInteger(revision) {
		return nil, validation("validation/invalid-type", "revision", revision)
	}
	site, err := m.findSite(id)
	if err != nil {
		return nil, err
	}
	if hasRevision && number(revision) != number(site["revision"]) {
		return nil, fail(calmlens.CodeSiteChanged)
	}
	if _, ok := body["name"]; ok {
		site["name"] = name
	}
	if origins != nil {
		site["origins"] = origins
	}
	if _, ok := body["defaultFolderId"]; ok {
		site["defaultFolderId"] = defaultFolderID
	}
	if hasHumanCheck {
		site["humanCheck"] = humanCheck
	}
	if hasNativeApps {
		site["nativeApps"] = nativeApps
	}
	site["comments"] = resolveCommentSettings(comments, asJSON(site["comments"]))
	site["theme"] = resolveSiteTheme(theme, asJSON(site["theme"]))
	site["updatedAt"] = now
	site["revision"] = int64(number(site["revision"])) + 1
	return site, nil
}

// deleteSite deletes a site with its threads, comments and readers' profiles (commenters); their
// author records stay.
func (m *MockServerClient) deleteSite(id string) (any, error) {
	if _, err := m.findSite(id); err != nil {
		return nil, err
	}
	delete(m.DatabaseStorage.Sites, id)
	for _, records := range []map[string]calmlens.JSON{m.DatabaseStorage.CommentThreads, m.DatabaseStorage.Comments, m.DatabaseStorage.Commenters} {
		maps.DeleteFunc(records, func(_ string, record calmlens.JSON) bool { return record["siteId"] == id })
	}
	return calmlens.JSON{}, nil
}

// importComments imports lines like the API (CommentServerApi.ts), in order: a line imported
// before is skipped, or with update corrected (importedCommentChange); a line with no text is a
// deleted placeholder; otherwise its thread is found by key (or created); a reply whose parent
// isn't imported in that thread fails with comment/parent-not-found; and its author is found
// (or created) as the site's commenter "sso:<author ID>", or "email:<SHA-256 of the email>" for an
// author with no ID, a reader with an author record of the same ID.
func (m *MockServerClient) importComments(siteID string, body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"comments", "classify", "update"}); err != nil {
		return nil, err
	}
	lines, err := checkImportLines(field(body, "comments"), now)
	if err != nil {
		return nil, err
	}
	for _, flag := range []string{"classify", "update"} {
		if value, ok := body[flag]; ok {
			if _, isBool := value.(bool); !isBool {
				return nil, validation("validation/invalid-type", flag, value)
			}
		}
	}
	if _, err = m.findSite(siteID); err != nil {
		return nil, err
	}
	update := body["update"] == true
	imported, updated, skipped, failed := 0, 0, 0, []any{}
	seen := map[string]bool{}
	for _, line := range lines {
		if strings.TrimSpace(line.body) == "" {
			line.status = "deleted"
		}
		existing := m.importedComment(siteID, line.id)
		first := !seen[line.id]
		seen[line.id] = true
		if existing != nil {
			if update && first && updateImportedComment(existing, line, now) {
				updated++
			} else {
				skipped++
			}
			continue
		}
		thread := m.importThread(siteID, line)
		var parent calmlens.JSON
		if line.parentID != "" {
			parent = m.importedComment(siteID, line.parentID)
			if parent == nil || parent["threadId"] != thread["id"] {
				failed = append(failed, calmlens.JSON{"id": line.id, "code": string(calmlens.CodeCommentParentNotFound)})
				continue
			}
		}
		commenter := m.importCommenter(siteID, line)
		comment := calmlens.JSON{
			"id": m.options.CreateID("cmt"), "siteId": siteID, "threadId": thread["id"], "parentId": nil, "depth": int64(0),
			"commenterId": commenter["id"], "body": line.body, "status": line.status, "removedBy": nil, "featured": false,
			"likes": int64(0), "source": "imported", "importId": line.id, "createdAt": line.createdAt, "editedAt": nil, "updatedAt": now,
		}
		if parent != nil {
			comment["parentId"], comment["depth"] = parent["id"], int64(number(parent["depth"]))+1
		}
		switch line.status {
		case "deleted":
			comment["body"] = ""
		case "removed":
			comment["removedBy"] = "moderator"
		}
		m.DatabaseStorage.Comments[text(comment["id"])] = comment
		if isVisibleComment(comment) {
			last, _ := asNumber(thread["lastCommentAt"])
			thread["lastCommentAt"] = max(int64(last), line.createdAt)
		}
		imported++
	}
	return calmlens.JSON{"imported": imported, "updated": updated, "skipped": skipped, "failed": failed}, nil
}

// updateImportedComment corrects a comment imported before from its line again, like the API's
// importedCommentChange, and reports whether it changed: an import takes a comment down or deletes
// it but never brings one back, and a deleted comment stays as it is.
func updateImportedComment(comment calmlens.JSON, line importLine, now int64) bool {
	current := text(comment["status"])
	if current == "deleted" {
		return false
	}
	status := current
	switch {
	case line.status == "deleted":
		status = "deleted"
	case line.status == "removed":
		status = "removed"
	}
	body := line.body
	if status == "deleted" {
		body = ""
	}
	if status == current && body == text(comment["body"]) {
		return false
	}
	switch status {
	case "removed":
		if comment["removedBy"] == nil {
			comment["removedBy"] = "moderator"
		}
	case "deleted":
		comment["removedBy"] = nil
	}
	comment["status"], comment["body"], comment["updatedAt"] = status, body, now
	return true
}

// importedComment is the site's comment imported with source ID importID, or nil.
func (m *MockServerClient) importedComment(siteID, importID string) calmlens.JSON {
	for _, comment := range m.DatabaseStorage.Comments {
		if comment["siteId"] == siteID && comment["importId"] == importID {
			return comment
		}
	}
	return nil
}

// importThread is the site's thread for the line's key, created at the line's createdAt on first
// use; the line's URL and title, when it has them, replace the thread's.
func (m *MockServerClient) importThread(siteID string, line importLine) calmlens.JSON {
	var thread calmlens.JSON
	for _, candidate := range m.DatabaseStorage.CommentThreads {
		if candidate["siteId"] == siteID && candidate["key"] == line.key {
			thread = candidate
		}
	}
	if thread == nil {
		thread = calmlens.JSON{
			"id": m.options.CreateID("cthr"), "projectId": m.options.ProjectID, "siteId": siteID, "key": line.key,
			"url": nil, "title": nil, "status": "open", "premoderation": nil, "createdAt": line.createdAt,
			"lastCommentAt": nil, "revision": int64(1),
		}
		m.DatabaseStorage.CommentThreads[text(thread["id"])] = thread
	}
	if url := text(line.url); url != "" {
		thread["url"] = url
	}
	if title := text(line.title); title != "" {
		thread["title"] = title
	}
	return thread
}

// importCommenter is the site's commenter for the line's author, by "sso:<author ID>", or
// "email:<lowercase hex SHA-256 of the email>" for an author with no ID: created on first use, with an author record of the same ID first and last seen at the line's createdAt,
// else their name is replaced, their email when the line has one, and lastSeenAt rises.
func (m *MockServerClient) importCommenter(siteID string, line importLine) calmlens.JSON {
	subject := "sso:" + line.authorID
	if line.authorID == "" {
		digest := sha256.Sum256([]byte(line.email.(string)))
		subject = "email:" + hex.EncodeToString(digest[:])
	}
	name := cmp.Or(line.name, "Reader")
	for _, commenter := range m.DatabaseStorage.Commenters {
		if commenter["siteId"] == siteID && commenter["subject"] == subject {
			commenter["name"] = name
			if line.email != nil {
				commenter["email"] = line.email
			}
			commenter["lastSeenAt"] = max(int64(number(commenter["lastSeenAt"])), line.createdAt)
			return commenter
		}
	}
	commenter := calmlens.JSON{
		"id": m.options.CreateID("cmtr"), "siteId": siteID, "subject": subject, "name": name, "avatar": nil,
		"email": line.email, "replyEmails": true, "createdAt": line.createdAt, "lastSeenAt": line.createdAt,
	}
	m.DatabaseStorage.Commenters[text(commenter["id"])] = commenter
	m.touchAuthor(text(commenter["id"]), line.createdAt)
	return commenter
}

// toCommentThread is the thread as the API returns it, with its visible comments counted.
func (m *MockServerClient) toCommentThread(thread calmlens.JSON) calmlens.JSON {
	count := 0
	for _, comment := range m.DatabaseStorage.Comments {
		if comment["threadId"] == thread["id"] && isVisibleComment(comment) {
			count++
		}
	}
	view := maps.Clone(thread)
	view["commentCount"] = count
	return view
}

// listCommentThreads pages a site's threads, newest first, by status and key.
func (m *MockServerClient) listCommentThreads(siteID string, q url.Values) (any, error) {
	size, err := cursorPageQuery(q, "status", "key")
	if err != nil {
		return nil, err
	}
	status := q.Get("status")
	if q.Has("status") && status != "open" && status != "closed" {
		return nil, validation("validation/invalid-value", "status", status)
	}
	key := strings.TrimSpace(q.Get("key"))
	if q.Has("key") && key == "" {
		return nil, validation("validation/too-small", "key", key)
	}
	if _, err = m.findSite(siteID); err != nil {
		return nil, err
	}
	items := []calmlens.JSON{}
	for _, thread := range m.DatabaseStorage.CommentThreads {
		if thread["siteId"] == siteID && (!q.Has("status") || thread["status"] == status) && (!q.Has("key") || thread["key"] == key) {
			items = append(items, thread)
		}
	}
	page, err := keysetPage(items, newestFirstOrdering, q.Get("cursor"), "comment-threads:"+siteID+":"+status+":"+key, size)
	if err != nil {
		return nil, err
	}
	page["items"] = mapItems(page, m.toCommentThread)
	return page, nil
}

// mapItems is a page's items turned into views.
func mapItems(page calmlens.JSON, view func(calmlens.JSON) calmlens.JSON) []calmlens.JSON {
	listed := page["items"].([]calmlens.JSON)
	views := make([]calmlens.JSON, len(listed))
	for i, item := range listed {
		views[i] = view(item)
	}
	return views
}

func (m *MockServerClient) commentThreadRoute(method, id, suffix string, body calmlens.JSON) (any, error) {
	switch {
	case method == "GET" && suffix == "":
		thread, err := m.findCommentThread(id)
		if err != nil {
			return nil, err
		}
		return m.toCommentThread(thread), nil
	case method == "PATCH" && suffix == "":
		return m.updateCommentThread(id, body)
	}
	return nil, errUnknownRoute
}

// updateCommentThread changes each field the body gives, and the revision moves on.
func (m *MockServerClient) updateCommentThread(id string, body calmlens.JSON) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"status", "premoderation", "title", "url"}); err != nil {
		return nil, err
	}
	changes := calmlens.JSON{}
	if status, ok := body["status"]; ok {
		if status != "open" && status != "closed" {
			return nil, validation("validation/invalid-value", "status", status)
		}
		changes["status"] = status
	}
	if premoderation, ok := body["premoderation"]; ok {
		if premoderation != nil {
			if err := checkEnum(premoderation, "premoderation", commentPremoderations); err != nil {
				return nil, err
			}
		}
		changes["premoderation"] = premoderation
	}
	if title, ok := body["title"]; ok {
		checked, err := checkThreadTitle(title, "title")
		if err != nil {
			return nil, err
		}
		changes["title"] = checked
	}
	if value, ok := body["url"]; ok {
		checked, err := checkHTTPURL(value, "url")
		if err != nil {
			return nil, err
		}
		changes["url"] = checked
	}
	thread, err := m.findCommentThread(id)
	if err != nil {
		return nil, err
	}
	maps.Copy(thread, changes)
	thread["revision"] = int64(number(thread["revision"])) + 1
	return m.toCommentThread(thread), nil
}

// toComment is the comment as the API returns it: its author from the commenter, and its
// visible direct replies counted.
func (m *MockServerClient) toComment(comment calmlens.JSON) calmlens.JSON {
	author := calmlens.JSON{"id": comment["commenterId"], "name": "", "avatarUrl": nil}
	if commenter := m.DatabaseStorage.Commenters[text(comment["commenterId"])]; commenter != nil {
		author["name"] = commenter["name"]
	}
	replies := 0
	for _, reply := range m.DatabaseStorage.Comments {
		if reply["parentId"] == comment["id"] && isVisibleComment(reply) {
			replies++
		}
	}
	view := calmlens.JSON{"author": author, "assetId": nil, "attachments": []any{}, "replyCount": replies}
	for _, key := range []string{"id", "siteId", "threadId", "parentId", "depth", "body", "status", "removedBy", "featured", "likes", "source", "createdAt", "editedAt"} {
		view[key] = comment[key]
	}
	return view
}

// listComments pages a site's comments in any status, newest first, by thread, author and
// status.
func (m *MockServerClient) listComments(siteID string, q url.Values) (any, error) {
	size, err := cursorPageQuery(q, "threadId", "authorId", "status")
	if err != nil {
		return nil, err
	}
	threadID, authorID, status := q.Get("threadId"), q.Get("authorId"), q.Get("status")
	if q.Has("threadId") && !commentThreadID.MatchString(threadID) {
		return nil, validation("validation/invalid-format", "threadId", threadID)
	}
	if q.Has("authorId") && !commenterIDValue.MatchString(authorID) {
		return nil, validation("validation/invalid-format", "authorId", authorID)
	}
	if q.Has("status") && !contains(commentStatuses, status) {
		return nil, validation("validation/invalid-value", "status", status)
	}
	if _, err = m.findSite(siteID); err != nil {
		return nil, err
	}
	items := []calmlens.JSON{}
	for _, comment := range m.DatabaseStorage.Comments {
		if comment["siteId"] == siteID && (!q.Has("threadId") || comment["threadId"] == threadID) &&
			(!q.Has("authorId") || comment["commenterId"] == authorID) && (!q.Has("status") || comment["status"] == status) {
			items = append(items, comment)
		}
	}
	page, err := keysetPage(items, newestFirstOrdering, q.Get("cursor"), "comments:"+siteID+":"+threadID+":"+authorID+":"+status, size)
	if err != nil {
		return nil, err
	}
	page["items"] = mapItems(page, m.toComment)
	return page, nil
}

func (m *MockServerClient) commentRoute(method, id, suffix string, body calmlens.JSON, now int64) (any, error) {
	switch {
	case method == "GET" && suffix == "":
		comment, err := m.findComment(id)
		if err != nil {
			return nil, err
		}
		return m.toComment(comment), nil
	case method == "PATCH" && suffix == "":
		return m.updateComment(id, body, now)
	}
	return nil, errUnknownRoute
}

// updateComment features a comment; status removed takes it down as a moderator, and published
// restores only a comment a moderator took down.
func (m *MockServerClient) updateComment(id string, body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"featured", "status"}); err != nil {
		return nil, err
	}
	featured, hasFeatured := body["featured"]
	if _, isBool := featured.(bool); hasFeatured && !isBool {
		return nil, validation("validation/invalid-type", "featured", featured)
	}
	status, hasStatus := body["status"]
	if hasStatus {
		if err := checkEnum(status, "status", []string{"removed", "published"}); err != nil {
			return nil, err
		}
	}
	comment, err := m.findComment(id)
	if err != nil {
		return nil, err
	}
	if hasFeatured {
		comment["featured"] = featured
	}
	switch {
	case status == "removed" && comment["status"] != "deleted":
		comment["status"], comment["removedBy"] = "removed", "moderator"
	case status == "published" && comment["removedBy"] == "moderator":
		comment["status"], comment["removedBy"] = "published", nil
	}
	comment["updatedAt"] = now
	return m.toComment(comment), nil
}

// authorProfile is the profile hosted Comments keeps for the reader whose commenter ID is
// authorID, with their visible comments counted, or nil for an author only uploads name. The mock
// imports and moderates no pictures, so avatar is always null.
func (m *MockServerClient) authorProfile(authorID string) any {
	commenter := m.DatabaseStorage.Commenters[authorID]
	if commenter == nil {
		return nil
	}
	published := 0
	for _, comment := range m.DatabaseStorage.Comments {
		if comment["commenterId"] == authorID && isVisibleComment(comment) {
			published++
		}
	}
	var externalID any
	if subject, ok := strings.CutPrefix(text(commenter["subject"]), "sso:"); ok {
		externalID = subject
	}
	return calmlens.JSON{
		"siteId": commenter["siteId"], "externalId": externalID, "name": commenter["name"], "avatar": nil,
		"email": commenter["email"], "replyEmails": commenter["replyEmails"], "publishedComments": published,
		"createdAt": commenter["createdAt"],
	}
}

// readerSiteActivity adds each reader of the site who has an author record to activity, as the
// API records them from their first sign-in or import: seen at their createdAt, merged with
// their uploads there.
func (m *MockServerClient) readerSiteActivity(siteID string, activity map[string]calmlens.JSON) {
	for id, commenter := range m.DatabaseStorage.Commenters {
		key := m.authorKey(id)
		if commenter["siteId"] != siteID || m.DatabaseStorage.Authors[key] == nil {
			continue
		}
		at := int64(number(commenter["createdAt"]))
		site := activity[key]
		if site == nil {
			activity[key] = calmlens.JSON{"siteId": siteID, "strikes": 0, "firstSeenAt": at, "lastSeenAt": at}
			continue
		}
		site["firstSeenAt"] = min(site["firstSeenAt"].(int64), at)
		site["lastSeenAt"] = max(site["lastSeenAt"].(int64), at)
	}
}

// exportAuthor is the author with their profile, and a reader's comments other than deleted
// ones, oldest first. The mock records no likes.
func (m *MockServerClient) exportAuthor(authorID string) (any, error) {
	author, err := m.findAuthor(authorID)
	if err != nil {
		return nil, err
	}
	own := []calmlens.JSON{}
	for _, comment := range m.DatabaseStorage.Comments {
		if comment["commenterId"] == authorID && comment["status"] != "deleted" {
			own = append(own, comment)
		}
	}
	slices.SortFunc(own, func(a, b calmlens.JSON) int {
		return cmp.Or(cmp.Compare(number(a["createdAt"]), number(b["createdAt"])), strings.Compare(text(a["id"]), text(b["id"])))
	})
	comments := make([]any, len(own))
	for i, comment := range own {
		thread := m.DatabaseStorage.CommentThreads[text(comment["threadId"])]
		comments[i] = calmlens.JSON{
			"id": comment["id"], "threadKey": text(thread["key"]), "threadUrl": thread["url"], "parentId": comment["parentId"],
			"body": comment["body"], "attachments": []any{}, "status": comment["status"], "createdAt": comment["createdAt"], "editedAt": comment["editedAt"],
		}
	}
	return calmlens.JSON{"author": m.toAuthor(author, m.authorStrikes()), "comments": comments, "likes": []any{}}, nil
}

// deleteAuthor deletes the author, and erases a reader with the same ID: their profile goes and
// their comments become deleted placeholders with no text.
func (m *MockServerClient) deleteAuthor(authorID string, now int64) (any, error) {
	if _, err := m.findAuthor(authorID); err != nil {
		return nil, err
	}
	delete(m.DatabaseStorage.Authors, m.authorKey(authorID))
	if m.DatabaseStorage.Commenters[authorID] == nil {
		return calmlens.JSON{}, nil
	}
	delete(m.DatabaseStorage.Commenters, authorID)
	for _, comment := range m.DatabaseStorage.Comments {
		if comment["commenterId"] == authorID && comment["status"] != "deleted" {
			comment["status"], comment["body"], comment["removedBy"], comment["updatedAt"] = "deleted", "", nil, now
		}
	}
	return calmlens.JSON{}, nil
}
