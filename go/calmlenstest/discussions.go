package calmlenstest

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"maps"
	"math"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf16"

	"calmlens.com/go/calmlens"
)

// ---- Settings and discussions ------------------------------------------------------------------
// Settings, threads, posts and author profiles live in DatabaseStorage, as the API keeps them in
// DiscussionModel.ts / AuthorModel.ts. Posts come only from imports: the mock has no discussions
// widget. Counts (postCount, replyCount, publishedPosts) are counted when read; a post counts
// when readers can see it (published or limited). Imports ignore classify and record no likes.

const (
	// sitesMaxPerProject and siteOriginsMax are the API's limits.
	sitesMaxPerProject = 50
	siteOriginsMax     = 20
	// The longest project origin, page URL, thread title, thread key, import ID, author name and
	// post body the API takes (Discussions.ts), in UTF-16 code units.
	siteOriginMaxLength      = 253
	httpURLMaxLength         = 2048
	threadTitleMaxLength     = 300
	threadKeyMaxLength       = 256
	threadNamespaceMaxLength = 64
	threadMembersMax         = 100
	authorIDMaxLength        = 256
	importIDMaxLength        = 256
	authorNameMaxLength      = 64
	postBodyMaxLength        = 5000
	postTitleMaxLength       = 140
	postAttachmentsMax       = 4
	discussionImportMaxLines = 1000
	// discussionImportEarliestCreatedAt is the earliest time an imported post may have (1990), and
	// discussionImportClockSkewMS how far ahead of the clock it may be (Discussions.ts).
	discussionImportEarliestCreatedAt = 631152000000
	discussionImportClockSkewMS       = 24 * 60 * 60 * 1000
	authorEmailMaxLength              = 320
	themeFontMaxLength                = 100
)

var (
	siteOrigin         = regexp.MustCompile(`^(?:https?://(?:[a-z0-9.-]+(?::\d{1,5})?|(?:localhost|127\.0\.0\.1):\*)|(?:capacitor|ionic|tauri)://[a-z0-9.-]+)$`)
	httpURLStart       = regexp.MustCompile(`^https?://`)
	hexColor           = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	emailAddress       = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
	discussionThreadID = regexp.MustCompile(`^thr_[0-9A-Za-z]{20}$`)

	discussionPremoderations = []string{"off", "new-authors", "all"}
	threadVisibilities       = []string{"public", "private"}
	siteHumanChecks          = []string{"off", "invisible", "always"}
	discussionSorts          = []string{"newest", "oldest", "top"}
	postStatuses             = []string{"published", "limited", "pending", "removed", "deleted"}
	siteThemeColors          = []string{"primary", "surface"}
	discussionSettingKeys    = []string{"enabled", "signIn", "premoderation", "newAuthorPosts", "sort", "reactions", "replyEmails", "avatarUploads", "attachments", "closeAfterDays", "branding"}
	siteThemeKeys            = []string{"colorScheme", "light", "dark", "radius", "fontFamily"}
	// newestFirstOrdering is every discussion list's order: createdAt, then ID, newest first.
	newestFirstOrdering = []sortRule{{Field: "createdAt", Direction: sortDescending}, {Field: "id", Direction: sortDescending}}
)

// defaultDiscussionSettings are a new project's discussion settings (DEFAULT_DISCUSSION_SETTINGS).
func defaultDiscussionSettings() calmlens.JSON {
	return calmlens.JSON{
		"enabled": true, "signIn": calmlens.JSON{"sso": true, "email": true}, "premoderation": "off",
		"newAuthorPosts": float64(3), "sort": "newest", "reactions": true, "replyEmails": true, "avatarUploads": true, "attachments": false, "closeAfterDays": nil,
		"branding": true,
	}
}

// resolveDiscussionSettings merges settings over base (resolveDiscussionSettings): signIn
// merges key by key.
func resolveDiscussionSettings(settings, base calmlens.JSON) calmlens.JSON {
	resolved := maps.Clone(base)
	maps.Copy(resolved, settings)
	merged := maps.Clone(asJSON(base["signIn"]))
	maps.Copy(merged, asJSON(settings["signIn"]))
	resolved["signIn"] = merged
	return resolved
}

// defaultSiteTheme is a new project's theme (DEFAULT_SITE_THEME).
func defaultSiteTheme() calmlens.JSON {
	return calmlens.JSON{
		"colorScheme": "auto", "light": calmlens.JSON{"primary": nil, "surface": nil}, "dark": calmlens.JSON{"primary": nil, "surface": nil},
		"radius": nil, "fontFamily": nil,
	}
}

// resolveSiteTheme merges theme values over base (resolveSiteTheme in SiteTheme.ts): a palette
// given replaces the whole palette.
func resolveSiteTheme(theme, base calmlens.JSON) calmlens.JSON {
	resolved := maps.Clone(base)
	maps.Copy(resolved, theme)
	return resolved
}

// isVisiblePost is whether readers can see a post, so it counts.
func isVisiblePost(post calmlens.JSON) bool {
	return post["status"] == "published" || post["status"] == "limited"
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
	var n float64
	switch v := value.(type) {
	case float64:
		if v != math.Trunc(v) || math.IsInf(v, 0) {
			return validation("validation/invalid-type", path, value)
		}
		n = v
	case int:
		n = float64(v)
	case int64:
		n = float64(v)
	default:
		return validation("validation/invalid-type", path, value)
	}
	switch {
	case n < low:
		return validation("validation/too-small", path, n)
	case n > high:
		return validation("validation/too-big", path, n)
	}
	return nil
}

// checkSiteOrigins checks a project's origins: up to 20, each trimmed and lowercased, a scheme and
// host with no path. An http or https origin may have a port, localhost and 127.0.0.1 may take
// any port with ":*", and an app's capacitor://, ionic:// or tauri:// origin has none.
func checkSiteOrigins(value any, basePath string) ([]any, error) {
	origins, ok := value.([]any)
	if !ok {
		return nil, validation("validation/invalid-type", basePath, value)
	}
	checked := make([]any, len(origins))
	for i, origin := range origins {
		path := basePath + "." + strconv.Itoa(i)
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
		return nil, validation("validation/too-big", basePath, value)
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

// checkAuthorID checks an author ID, kept as given.
func checkAuthorID(value any, path string) (string, error) {
	id, ok := value.(string)
	switch {
	case !ok:
		return "", validation("validation/invalid-type", path, value)
	case id == "":
		return "", validation("validation/too-small", path, value)
	case utf16Length(id) > authorIDMaxLength:
		return "", validation("validation/too-big", path, value)
	}
	return id, nil
}

// checkThreadMembers checks a private thread's members: up to 100 author IDs, each once, and at
// least minimum.
func checkThreadMembers(value any, minimum int) ([]string, error) {
	list, ok := value.([]any)
	if !ok {
		return nil, validation("validation/invalid-type", "members", value)
	}
	members := make([]string, len(list))
	seen := map[string]bool{}
	for i, entry := range list {
		member, err := checkAuthorID(entry, "members."+strconv.Itoa(i))
		if err != nil {
			return nil, err
		}
		members[i] = member
		seen[member] = true
	}
	switch {
	case len(members) < minimum:
		return nil, validation("validation/too-small", "members", value)
	case len(members) > threadMembersMax:
		return nil, validation("validation/too-big", "members", value)
	case len(seen) != len(members):
		return nil, validation("validation/invalid-value", "members", value)
	}
	return members, nil
}

// hasThreadMember is whether an author is one of a stored thread's members.
func hasThreadMember(thread calmlens.JSON, authorID string) bool {
	members, _ := thread["members"].([]string)
	return slices.Contains(members, authorID)
}

// checkDiscussionSettings checks discussion settings to change, as DISCUSSION_SETTINGS_SCHEMA
// (or its JSON Merge Patch when mergePatch is true) reads them. It returns nil when left out.
func checkDiscussionSettings(value any, path string, mergePatch bool) (calmlens.JSON, error) {
	if value == absent {
		return nil, nil
	}
	settings, err := checkObject(value, path)
	if err != nil {
		return nil, err
	}
	if err = rejectUnknownKeys(settings, path, discussionSettingKeys); err != nil {
		return nil, err
	}
	checked := maps.Clone(settings)
	for _, key := range []string{"enabled", "reactions", "replyEmails", "avatarUploads", "attachments", "branding"} {
		if setting, ok := settings[key]; ok {
			if mergePatch && setting == nil {
				continue
			}
			if _, isBool := setting.(bool); !isBool {
				return nil, validation("validation/invalid-type", path+"."+key, setting)
			}
		}
	}
	if value, ok := settings["signIn"]; ok && !(mergePatch && value == nil) {
		signIn, err := checkObject(value, path+".signIn")
		if err != nil {
			return nil, err
		}
		if err = rejectUnknownKeys(signIn, path+".signIn", []string{"sso", "email"}); err != nil {
			return nil, err
		}
		for _, key := range []string{"sso", "email"} {
			if v, exists := signIn[key]; exists {
				if mergePatch && v == nil {
					continue
				}
				if _, isBool := v.(bool); !isBool {
					return nil, validation("validation/invalid-type", path+".signIn."+key, v)
				}
			}
		}
	}
	if value, ok := settings["premoderation"]; ok && !(mergePatch && value == nil) {
		if err := checkEnum(value, path+".premoderation", discussionPremoderations); err != nil {
			return nil, err
		}
	}
	if value, ok := settings["newAuthorPosts"]; ok && !(mergePatch && value == nil) {
		if err := checkInteger(value, path+".newAuthorPosts", 1, 50); err != nil {
			return nil, err
		}
	}
	if value, ok := settings["sort"]; ok && !(mergePatch && value == nil) {
		if err := checkEnum(value, path+".sort", discussionSorts); err != nil {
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

// checkSiteTheme checks theme values to change, as SITE_THEME_SCHEMA (or its JSON Merge Patch when
// mergePatch is true) reads them. It returns them as the API reads them (colors and font trimmed),
// or nil when left out.
func checkSiteTheme(value any, path string, mergePatch bool) (calmlens.JSON, error) {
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
	if scheme, ok := theme["colorScheme"]; ok && !(mergePatch && scheme == nil) {
		if err = checkEnum(scheme, path+".colorScheme", []string{"auto", "light", "dark"}); err != nil {
			return nil, err
		}
	}
	checked := maps.Clone(theme)
	for _, scheme := range []string{"light", "dark"} {
		value, ok := theme[scheme]
		if !ok || (mergePatch && value == nil) {
			continue
		}
		palettePath := path + "." + scheme
		palette, err := checkObject(value, palettePath)
		if err != nil {
			return nil, err
		}
		if err = rejectUnknownKeys(palette, palettePath, siteThemeColors); err != nil {
			return nil, err
		}
		checkedPalette := calmlens.JSON{}
		for _, key := range siteThemeColors {
			color, exists := palette[key]
			if !exists {
				if !mergePatch {
					checkedPalette[key] = nil
				}
				continue
			}
			if color == nil {
				checkedPalette[key] = nil
				continue
			}
			text, ok := color.(string)
			if !ok {
				return nil, validation("validation/invalid-type", palettePath+"."+key, color)
			}
			if !hexColor.MatchString(strings.TrimSpace(text)) {
				return nil, validation("validation/invalid-format", palettePath+"."+key, strings.TrimSpace(text))
			}
			checkedPalette[key] = strings.TrimSpace(text)
		}
		checked[scheme] = checkedPalette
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

// importLine is an import line as DISCUSSION_IMPORT_LINE_SCHEMA reads it.
type importLine struct {
	id, parentID, namespace, key, threadStatus, body, status string
	url, title                                               any
	authorID, name                                           string // authorID is empty for an author with only an email
	email                                                    any
	postTitle                                                any
	rating                                                   *int
	verified                                                 bool
	createdAt                                                int64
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

// checkImportLines checks an import's lines, as DISCUSSION_IMPORT_BODY_SCHEMA reads them: 1 to
// 1,000.
func checkImportLines(value any, now int64) ([]importLine, error) {
	lines, ok := value.([]any)
	switch {
	case !ok:
		return nil, validation("validation/invalid-type", "posts", value)
	case len(lines) < 1:
		return nil, validation("validation/too-small", "posts", value)
	case len(lines) > discussionImportMaxLines:
		return nil, validation("validation/too-big", "posts", value)
	}
	checked := make([]importLine, len(lines))
	for i, value := range lines {
		path := "posts." + strconv.Itoa(i)
		line, err := checkObject(value, path)
		if err != nil {
			return nil, err
		}
		if err = rejectUnknownKeys(line, path, []string{"id", "parentId", "thread", "author", "body", "title", "rating", "verified", "attachments", "createdAt", "status"}); err != nil {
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
			if len(list) > postAttachmentsMax {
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
		if err = rejectUnknownKeys(thread, path+".thread", []string{"key", "url", "title", "namespace", "status"}); err != nil {
			return nil, err
		}
		result.namespace = "default"
		if value, ok := thread["namespace"]; ok {
			if result.namespace, err = checkString(value, path+".thread.namespace", 1, 64); err != nil {
				return nil, err
			}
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
		if ts, ok := thread["status"]; ok && ts != nil {
			if err = checkEnum(ts, path+".thread.status", []string{"open", "closed"}); err != nil {
				return nil, err
			}
			result.threadStatus = ts.(string)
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
		if result.name, err = checkString(field(author, "name"), path+".author.name", 0, authorNameMaxLength); err != nil {
			return nil, err
		}
		if email := author["email"]; email != nil {
			trimmed, err := checkString(email, path+".author.email", 0, authorEmailMaxLength)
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
		if utf16Length(body) > postBodyMaxLength {
			return nil, validation("validation/too-big", path+".body", body)
		}
		result.body = body
		if rawTitle, hasTitle := line["title"]; hasTitle && rawTitle != nil {
			title, err := checkString(rawTitle, path+".title", 1, postTitleMaxLength)
			if err != nil {
				return nil, err
			}
			result.postTitle = title
		}
		if rawRating, hasRating := line["rating"]; hasRating {
			if err := checkInteger(rawRating, path+".rating", 1, 5); err != nil {
				return nil, err
			}
			rating := int(rawRating.(float64))
			result.rating = &rating
		}
		if rawVerified, hasVerified := line["verified"]; hasVerified {
			flag, ok := rawVerified.(bool)
			if !ok {
				return nil, validation("validation/invalid-type", path+".verified", rawVerified)
			}
			result.verified = flag
		}
		if !isInteger(line["createdAt"]) {
			return nil, validation("validation/invalid-type", path+".createdAt", field(line, "createdAt"))
		}
		result.createdAt = int64(line["createdAt"].(float64))
		if result.createdAt < discussionImportEarliestCreatedAt {
			return nil, validation("validation/too-small", path+".createdAt", line["createdAt"])
		}
		if result.createdAt > now+discussionImportClockSkewMS {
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

// cursorPageQuery checks a discussion list's query: only cursor, pageSize and filters, and the page
// size.
func cursorPageQuery(q url.Values, filters ...string) (int, error) {
	for _, key := range slices.Sorted(maps.Keys(q)) {
		if key != "cursor" && key != "pageSize" && !contains(filters, key) {
			return 0, unknownField("", key)
		}
	}
	return intRange(q, "pageSize", defaultPageSize, 1, maxPageSize)
}

func (m *MockServerClient) findThread(id string) (calmlens.JSON, error) {
	thread := m.DatabaseStorage.Threads[id]
	if thread == nil || thread["projectId"] != m.options.ProjectID {
		return nil, fail(calmlens.CodeThreadNotFound)
	}
	return thread, nil
}

func (m *MockServerClient) findPost(id string) (calmlens.JSON, error) {
	post := m.DatabaseStorage.Posts[id]
	if post == nil || post["projectId"] != m.options.ProjectID {
		return nil, fail(calmlens.CodePostNotFound)
	}
	return post, nil
}

// importDiscussions imports lines like the API (DiscussionServerApi.ts), in order: a line imported
// before is skipped, or with update corrected (importedPostChange); a line with no text is a
// deleted placeholder; otherwise its thread is found by key (or created); a reply whose parent
// isn't imported in that thread fails with post/parent-not-found; and its author is found
// (or created) on Authors using authorID directly for SSO or athr_ for email guests.
func (m *MockServerClient) importDiscussions(projectID string, body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"posts", "classify", "update"}); err != nil {
		return nil, err
	}
	lines, err := checkImportLines(field(body, "posts"), now)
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
	update := body["update"] == true
	imported, updated, skipped, failed := 0, 0, 0, []any{}
	seen := map[string]bool{}
	for _, line := range lines {
		if strings.TrimSpace(line.body) == "" {
			line.status = "deleted"
		}
		existing := m.importedPost(projectID, line.id)
		first := !seen[line.id]
		seen[line.id] = true
		if existing != nil {
			if update && first && updateImportedPost(existing, line, now) {
				updated++
			} else {
				skipped++
			}
			continue
		}
		thread := m.importThread(projectID, line)
		var parent calmlens.JSON
		if line.parentID != "" {
			parent = m.importedPost(projectID, line.parentID)
			if parent == nil || parent["threadId"] != thread["id"] {
				failed = append(failed, calmlens.JSON{"id": line.id, "code": string(calmlens.CodePostParentNotFound)})
				continue
			}
		}
		author := m.importAuthor(projectID, line)
		var rating any
		if line.rating != nil {
			rating = int64(*line.rating)
		}
		post := calmlens.JSON{
			"id": m.options.CreateID("post"), "projectId": projectID, "threadId": thread["id"], "parentId": nil, "depth": int64(0),
			"authorId": author["authorId"], "body": line.body, "title": line.postTitle, "rating": rating, "verified": line.verified,
			"status": line.status, "removedBy": nil, "removal": nil, "featured": false,
			"likes": int64(0), "source": "imported", "importId": line.id, "createdAt": line.createdAt, "editedAt": nil, "updatedAt": now,
			"revision": int64(1),
		}
		if parent != nil {
			post["parentId"], post["depth"] = parent["id"], int64(number(parent["depth"]))+1
		}
		switch line.status {
		case "deleted":
			post["body"] = ""
		case "removed":
			post["removedBy"] = "moderator"
		}
		m.DatabaseStorage.Posts[text(post["id"])] = post
		if isVisiblePost(post) {
			last, _ := asNumber(thread["lastPostAt"])
			thread["lastPostAt"] = max(int64(last), line.createdAt)
		}
		imported++
	}
	return calmlens.JSON{"imported": imported, "updated": updated, "skipped": skipped, "failed": failed}, nil
}

// updateImportedPost corrects a post imported before from its line again, like the API's
// importedPostChange, and reports whether it changed: an import takes a post down or deletes
// it but never brings one back, and a deleted post stays as it is.
func updateImportedPost(post calmlens.JSON, line importLine, now int64) bool {
	current := text(post["status"])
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
	if status == current && body == text(post["body"]) {
		return false
	}
	switch status {
	case "removed":
		if post["removedBy"] == nil {
			post["removedBy"] = "moderator"
		}
	case "deleted":
		post["removedBy"], post["removal"] = nil, nil
	}
	post["status"], post["body"], post["updatedAt"] = status, body, now
	post["revision"] = int64(number(post["revision"])) + 1
	return true
}

// importedPost is the project's post imported with source ID importID, or nil.
func (m *MockServerClient) importedPost(projectID, importID string) calmlens.JSON {
	for _, post := range m.DatabaseStorage.Posts {
		if post["projectId"] == projectID && post["importId"] == importID {
			return post
		}
	}
	return nil
}

// importThread is the project's thread for the line's key, created at the line's createdAt on first
// use; the line's URL and title, when it has them, replace the thread's.
func (m *MockServerClient) importThread(projectID string, line importLine) calmlens.JSON {
	var thread calmlens.JSON
	for _, candidate := range m.DatabaseStorage.Threads {
		if candidate["projectId"] == projectID && candidate["namespace"] == line.namespace && candidate["key"] == line.key {
			thread = candidate
		}
	}
	if thread == nil {
		thread = calmlens.JSON{
			"id": m.options.CreateID("thr"), "projectId": m.options.ProjectID, "namespace": line.namespace, "key": line.key,
			"url": nil, "title": nil, "status": cmp.Or(line.threadStatus, "open"), "premoderation": nil, "createdAt": line.createdAt,
			"lastPostAt": nil, "revision": int64(1), "visibility": "public", "members": []string{},
		}
		m.DatabaseStorage.Threads[text(thread["id"])] = thread
	} else if line.threadStatus != "" {
		thread["status"] = line.threadStatus
	}
	if url := text(line.url); url != "" {
		thread["url"] = url
	}
	if title := text(line.title); title != "" {
		thread["title"] = title
	}
	return thread
}

// importAuthor finds or creates the consolidated Author record for an imported post's author.
// SSO authors (with line.authorID) use line.authorID directly; guest authors (email only) get a
// generated athr_ ID keyed by "email:<sha256>".
func (m *MockServerClient) importAuthor(projectID string, line importLine) calmlens.JSON {
	subject := "sso:" + line.authorID
	if line.authorID == "" {
		digest := sha256.Sum256([]byte(line.email.(string)))
		subject = "email:" + hex.EncodeToString(digest[:])
	}
	name := cmp.Or(line.name, "Reader")
	var existing calmlens.JSON
	if line.authorID != "" {
		existing = m.DatabaseStorage.Authors[m.authorKey(line.authorID)]
	} else {
		for _, candidate := range m.DatabaseStorage.Authors {
			if candidate["projectId"] == projectID && candidate["subject"] == subject {
				existing = candidate
				break
			}
		}
	}
	if existing != nil {
		existing["name"] = name
		existing["subject"] = subject
		if line.email != nil {
			existing["email"] = line.email
		}
		if existing["profileCreatedAt"] == nil {
			existing["profileCreatedAt"] = line.createdAt
			existing["replyEmails"] = true
			existing["avatar"] = nil
		}
		existing["lastSeenAt"] = max(int64(number(existing["lastSeenAt"])), line.createdAt)
		return existing
	}
	authorID := line.authorID
	if authorID == "" {
		authorID = m.options.CreateID("athr")
	}
	author := calmlens.JSON{
		"id": authorID, "projectId": projectID, "authorId": authorID,
		"status": string(calmlens.AuthorStatusActive), "statusUntil": nil, "statusReason": nil,
		"statusActor": nil, "statusChangedAt": nil, "createdAt": line.createdAt, "lastSeenAt": line.createdAt,
		"revision": int64(1), "subject": subject, "name": name, "avatar": nil,
		"email": line.email, "replyEmails": true, "profileCreatedAt": line.createdAt,
	}
	m.DatabaseStorage.Authors[m.authorKey(authorID)] = author
	return author
}

// toThread is the thread as the API returns it, with its visible posts counted.
func (m *MockServerClient) toThread(thread calmlens.JSON) calmlens.JSON {
	count := 0
	buckets := [5]int{}
	ratingTotal := 0
	ratingSum := 0
	for _, post := range m.DatabaseStorage.Posts {
		if post["threadId"] == thread["id"] && isVisiblePost(post) {
			count++
			if post["parentId"] == nil && post["rating"] != nil {
				r := int(number(post["rating"]))
				if r >= 1 && r <= 5 {
					buckets[r-1]++
					ratingTotal++
					ratingSum += r
				}
			}
		}
	}
	average := 0.0
	if ratingTotal > 0 {
		average = math.Round(float64(ratingSum)/float64(ratingTotal)*10) / 10
	}
	view := maps.Clone(thread)
	view["postCount"] = count
	view["ratingSummary"] = calmlens.JSON{
		"count":   ratingTotal,
		"average": average,
		"counts":  calmlens.JSON{"1": buckets[0], "2": buckets[1], "3": buckets[2], "4": buckets[3], "5": buckets[4]},
	}
	return view
}

// listThreads pages a project's threads, newest first, by status, namespace, key,
// visibility and member.
func (m *MockServerClient) listThreads(projectID string, q url.Values) (any, error) {
	size, err := cursorPageQuery(q, "status", "key", "keys", "namespace", "visibility", "memberId")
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
	var keys []string
	if q.Has("keys") {
		rawKeys := q["keys"]
		if len(rawKeys) == 1 {
			keys = strings.Split(rawKeys[0], ",")
		} else {
			keys = slices.Clone(rawKeys)
		}
		if len(keys) == 0 {
			return nil, validation("validation/too-small", "keys", keys)
		}
		if len(keys) > 50 {
			return nil, validation("validation/too-big", "keys", keys)
		}
		for i, entry := range keys {
			trimmed := strings.TrimSpace(entry)
			cleaned, kErr := checkString(trimmed, "keys."+strconv.Itoa(i), 1, threadKeyMaxLength)
			if kErr != nil {
				return nil, kErr
			}
			keys[i] = cleaned
		}
	}
	namespace := ""
	if q.Has("namespace") {
		namespace, err = checkString(q.Get("namespace"), "namespace", 1, threadNamespaceMaxLength)
		if err != nil {
			return nil, err
		}
	}
	visibility, memberID := q.Get("visibility"), q.Get("memberId")
	if q.Has("visibility") {
		if err = checkEnum(visibility, "visibility", threadVisibilities); err != nil {
			return nil, err
		}
	}
	if q.Has("memberId") {
		if _, err = checkAuthorID(memberID, "memberId"); err != nil {
			return nil, err
		}
	}
	items := []calmlens.JSON{}
	for _, thread := range m.DatabaseStorage.Threads {
		if (q.Has("visibility") && thread["visibility"] != visibility) || (q.Has("memberId") && !hasThreadMember(thread, memberID)) {
			continue
		}
		if thread["projectId"] == projectID && (namespace == "" || thread["namespace"] == namespace) && (!q.Has("status") || thread["status"] == status) && (!q.Has("key") || thread["key"] == key) && (keys == nil || slices.Contains(keys, text(thread["key"]))) {
			items = append(items, thread)
		}
	}
	sortedKeys := slices.Clone(keys)
	slices.Sort(sortedKeys)
	page, err := keysetPage(items, newestFirstOrdering, q.Get("cursor"), "threads:"+projectID+":"+status+":"+key+":"+namespace+":"+strings.Join(sortedKeys, ",")+":"+visibility+":"+memberID, size)
	if err != nil {
		return nil, err
	}
	page["items"] = mapItems(page, m.toThread)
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

// createThread creates a public thread, or a private one for its members.
func (m *MockServerClient) createThread(projectID string, body calmlens.JSON, now int64) (any, error) {
	namespace, visibility := "default", "public"
	var err error
	if value, ok := body["namespace"]; ok {
		if namespace, err = checkString(value, "namespace", 1, threadNamespaceMaxLength); err != nil {
			return nil, err
		}
	}
	key, err := checkString(field(body, "key"), "key", 1, threadKeyMaxLength)
	if err != nil {
		return nil, err
	}
	if value := body["visibility"]; value != nil {
		if err = checkEnum(value, "visibility", threadVisibilities); err != nil {
			return nil, err
		}
		visibility = text(value)
	}
	members := []string{}
	sentMembers, hasMembers := body["members"]
	if hasMembers {
		if members, err = checkThreadMembers(sentMembers, 1); err != nil {
			return nil, err
		}
	}
	title, err := checkThreadTitle(body["title"], "title")
	if err != nil {
		return nil, err
	}
	pageURL, err := checkHTTPURL(body["url"], "url")
	if err != nil {
		return nil, err
	}
	premoderation := body["premoderation"]
	if premoderation != nil {
		if err = checkEnum(premoderation, "premoderation", discussionPremoderations); err != nil {
			return nil, err
		}
	}
	if err = rejectUnknownKeys(body, "", []string{"namespace", "key", "visibility", "members", "title", "url", "premoderation"}); err != nil {
		return nil, err
	}
	if (visibility == "private") != hasMembers {
		return nil, validation("validation/invalid-value", "members", field(body, "members"))
	}
	for _, existing := range m.DatabaseStorage.Threads {
		if existing["projectId"] == projectID && existing["namespace"] == namespace && existing["key"] == key {
			return nil, failWith(calmlens.CodeThreadAlreadyExists, calmlens.JSON{"threadId": existing["id"]})
		}
	}
	thread := calmlens.JSON{
		"id": m.options.CreateID("thr"), "projectId": projectID, "namespace": namespace, "key": key,
		"url": pageURL, "title": title, "status": "open", "visibility": visibility, "members": members,
		"premoderation": premoderation, "createdAt": now, "lastPostAt": nil, "revision": int64(1),
	}
	m.DatabaseStorage.Threads[text(thread["id"])] = thread
	return m.toThread(thread), nil
}

func (m *MockServerClient) threadRoute(method, id, suffix string, body calmlens.JSON) (any, error) {
	switch {
	case method == "GET" && suffix == "":
		thread, err := m.findThread(id)
		if err != nil {
			return nil, err
		}
		return m.toThread(thread), nil
	case method == "PATCH" && suffix == "":
		return m.updateThread(id, body)
	case method == "DELETE" && suffix == "":
		return m.deleteThread(id)
	}
	return nil, errUnknownRoute
}

// deleteThread deletes a thread, and its posts with it.
func (m *MockServerClient) deleteThread(id string) (any, error) {
	if _, err := m.findThread(id); err != nil {
		return nil, err
	}
	delete(m.DatabaseStorage.Threads, id)
	for postID, post := range m.DatabaseStorage.Posts {
		if post["threadId"] == id {
			delete(m.DatabaseStorage.Posts, postID)
		}
	}
	return calmlens.JSON{}, nil
}

// updateThread changes each field the body gives, and the revision moves on.
func (m *MockServerClient) updateThread(id string, body calmlens.JSON) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"status", "premoderation", "title", "url", "members", "revision"}); err != nil {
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
			if err := checkEnum(premoderation, "premoderation", discussionPremoderations); err != nil {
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
	members, hasMembers := body["members"]
	if hasMembers {
		checked, err := checkThreadMembers(members, 0)
		if err != nil {
			return nil, err
		}
		changes["members"] = checked
	}
	revision, hasRevision := body["revision"]
	if hasRevision {
		if err := checkInteger(revision, "revision", 1, math.MaxFloat64); err != nil {
			return nil, err
		}
	}
	thread, err := m.findThread(id)
	if err != nil {
		return nil, err
	}
	if hasMembers && thread["visibility"] != "private" {
		return nil, fail(calmlens.CodeThreadNotPrivate)
	}
	if hasRevision && number(revision) != number(thread["revision"]) {
		return nil, fail(calmlens.CodeThreadChanged)
	}
	if len(changes) > 0 {
		maps.Copy(thread, changes)
		thread["revision"] = int64(number(thread["revision"])) + 1
	}
	return m.toThread(thread), nil
}

// toPost is the post as the API returns it: its author from Authors, and its
// visible direct replies counted.
func (m *MockServerClient) toPost(post calmlens.JSON) calmlens.JSON {
	author := calmlens.JSON{"authorId": post["authorId"], "name": "", "avatarUrl": nil}
	if record := m.DatabaseStorage.Authors[m.authorKey(text(post["authorId"]))]; record != nil && record["name"] != nil {
		author["name"] = record["name"]
	}
	replies := 0
	for _, reply := range m.DatabaseStorage.Posts {
		if reply["parentId"] == post["id"] && isVisiblePost(reply) {
			replies++
		}
	}
	// The mock masks no words.
	view := calmlens.JSON{"author": author, "assetId": nil, "maskedBody": nil, "maskedTitle": nil, "attachments": []any{}, "replyCount": replies}
	for _, key := range []string{"id", "projectId", "threadId", "parentId", "depth", "body", "title", "rating", "verified", "status", "removedBy", "removal", "featured", "likes", "source", "createdAt", "editedAt", "revision"} {
		view[key] = post[key]
	}
	return view
}

// listPosts pages a project's posts in any status, newest first, by thread, author and status.
func (m *MockServerClient) listPosts(projectID string, q url.Values) (any, error) {
	size, err := cursorPageQuery(q, "threadId", "authorId", "status")
	if err != nil {
		return nil, err
	}
	threadID, authorID, status := q.Get("threadId"), q.Get("authorId"), q.Get("status")
	if q.Has("threadId") && !discussionThreadID.MatchString(threadID) {
		return nil, validation("validation/invalid-format", "threadId", threadID)
	}
	if q.Has("authorId") {
		if authorID == "" {
			return nil, validation("validation/too-small", "authorId", authorID)
		}
		if utf16Length(authorID) > 256 {
			return nil, validation("validation/too-big", "authorId", authorID)
		}
	}
	if q.Has("status") && !contains(postStatuses, status) {
		return nil, validation("validation/invalid-value", "status", status)
	}
	items := []calmlens.JSON{}
	for _, post := range m.DatabaseStorage.Posts {
		if post["projectId"] == projectID && (!q.Has("threadId") || post["threadId"] == threadID) &&
			(!q.Has("authorId") || post["authorId"] == authorID) && (!q.Has("status") || post["status"] == status) {
			items = append(items, post)
		}
	}
	page, err := keysetPage(items, newestFirstOrdering, q.Get("cursor"), "posts:"+projectID+":"+threadID+":"+authorID+":"+status, size)
	if err != nil {
		return nil, err
	}
	page["items"] = mapItems(page, m.toPost)
	return page, nil
}

func (m *MockServerClient) postRoute(method, id, suffix string, body calmlens.JSON, now int64) (any, error) {
	switch {
	case method == "GET" && suffix == "":
		post, err := m.findPost(id)
		if err != nil {
			return nil, err
		}
		return m.toPost(post), nil
	case method == "PATCH" && suffix == "":
		return m.updatePost(id, body, now)
	case method == "POST" && suffix == "decisions":
		return m.decidePost(id, body, now)
	}
	return nil, errUnknownRoute
}

// decidePost answers POST /posts/:postId/decisions: the mock's posts are imported without an asset,
// so the decision is kept on the post itself.
func (m *MockServerClient) decidePost(id string, body calmlens.JSON, now int64) (any, error) {
	decision, note, categories, reason, err := readDecision(body, postDecisions)
	if err != nil {
		return nil, err
	}
	post, err := m.findPost(id)
	if err != nil {
		return nil, err
	}
	if post["status"] == "deleted" {
		return nil, fail(calmlens.CodePostNotFound)
	}
	status := "removed"
	switch decision {
	case OutcomeAllowed:
		status = "published"
	case OutcomeLimited:
		status = "limited"
	}
	if status == post["status"] {
		return nil, fail(calmlens.CodeAssetDecisionUnchanged)
	}
	post["status"], post["removedBy"], post["removal"] = status, nil, nil
	if status == "removed" {
		post["removedBy"] = "moderator"
		post["removal"] = calmlens.JSON{"reason": reason, "categories": categories, "note": note}
	}
	post["revision"] = int64(number(post["revision"])) + 1
	post["updatedAt"] = now
	return m.toPost(post), nil
}

// updatePost features a post or stops featuring it.
func (m *MockServerClient) updatePost(id string, body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"featured", "revision"}); err != nil {
		return nil, err
	}
	featured, hasFeatured := body["featured"]
	if _, isBool := featured.(bool); hasFeatured && !isBool {
		return nil, validation("validation/invalid-type", "featured", featured)
	}
	revision, hasRevision := body["revision"]
	if hasRevision {
		if err := checkInteger(revision, "revision", 1, math.MaxFloat64); err != nil {
			return nil, err
		}
	}
	post, err := m.findPost(id)
	if err != nil {
		return nil, err
	}
	if hasRevision && number(revision) != number(post["revision"]) {
		return nil, fail(calmlens.CodePostChanged)
	}
	if featured == true && !isVisiblePost(post) {
		return nil, fail(calmlens.CodePostNotVisible)
	}
	previousFeatured := post["featured"] == true
	if hasFeatured {
		post["featured"] = featured
		post["revision"] = int64(number(post["revision"])) + 1
		post["updatedAt"] = now
	}
	nowFeatured := post["featured"] == true
	if nowFeatured && !previousFeatured {
		m.recordPostFeatureEvent(calmlens.EventPostFeatured, post, now)
	} else if !nowFeatured && previousFeatured {
		m.recordPostFeatureEvent(calmlens.EventPostUnfeatured, post, now)
	}
	return m.toPost(post), nil
}

func (m *MockServerClient) recordPostFeatureEvent(eventType calmlens.EventType, post calmlens.JSON, now int64) {
	thread := m.DatabaseStorage.Threads[text(post["threadId"])]
	threadNamespace, threadKey := "default", ""
	if thread != nil {
		threadNamespace = text(thread["namespace"])
		threadKey = text(thread["key"])
	}
	actor := mockAPIKeyActor()
	m.events = append(m.events, calmlens.JSON{
		"id": m.options.CreateID("evt"), "projectId": m.options.ProjectID,
		"actor": calmlens.JSON{"type": actor.Type, "id": actor.ID},
		"type":  string(eventType), "severity": string(calmlens.SeverityLow), "title": string(eventType),
		"description": nil, "resource": nil, "createdAt": now,
		"facts": []any{
			calmlens.JSON{"key": string(calmlens.FactThreadNamespace), "value": threadNamespace},
			calmlens.JSON{"key": string(calmlens.FactThreadID), "value": post["threadId"]},
			calmlens.JSON{"key": string(calmlens.FactThreadKey), "value": threadKey},
			calmlens.JSON{"key": string(calmlens.FactPostID), "value": post["id"]},
			calmlens.JSON{"key": string(calmlens.FactAuthorID), "value": post["authorId"]},
		},
	})
}

// authorProfile is the profile hosted Discussions keeps for an author, with their visible posts
// counted, or nil for an author only uploads name. The mock imports and moderates no pictures, so
// avatar is always null.
func (m *MockServerClient) authorProfile(authorID string) any {
	author := m.DatabaseStorage.Authors[m.authorKey(authorID)]
	if author == nil || author["name"] == nil {
		return nil
	}
	published := 0
	for _, post := range m.DatabaseStorage.Posts {
		if post["projectId"] == m.options.ProjectID && post["authorId"] == authorID && isVisiblePost(post) {
			published++
		}
	}
	return calmlens.JSON{
		"name": author["name"], "avatar": nil,
		"email": author["email"], "replyEmails": author["replyEmails"], "publishedPosts": published,
		"createdAt": author["profileCreatedAt"],
	}
}

// exportAuthor is the author with their profile, and their posts other than deleted
// ones, oldest first. The mock records no likes.
func (m *MockServerClient) exportAuthor(authorID string) (any, error) {
	author, err := m.findAuthor(authorID)
	if err != nil {
		return nil, err
	}
	own := []calmlens.JSON{}
	for _, post := range m.DatabaseStorage.Posts {
		if post["projectId"] == m.options.ProjectID && post["authorId"] == authorID && post["status"] != "deleted" {
			own = append(own, post)
		}
	}
	slices.SortFunc(own, func(a, b calmlens.JSON) int {
		return cmp.Or(cmp.Compare(number(a["createdAt"]), number(b["createdAt"])), strings.Compare(text(a["id"]), text(b["id"])))
	})
	posts := make([]any, len(own))
	for i, post := range own {
		thread := m.DatabaseStorage.Threads[text(post["threadId"])]
		posts[i] = calmlens.JSON{
			"id": post["id"], "threadNamespace": text(thread["namespace"]), "threadKey": text(thread["key"]), "threadUrl": thread["url"], "parentId": post["parentId"],
			"body": post["body"], "attachments": []any{}, "status": post["status"], "createdAt": post["createdAt"], "editedAt": post["editedAt"],
			"revision": post["revision"],
		}
	}
	return calmlens.JSON{"author": m.toAuthor(author, m.authorStrikes()), "posts": posts, "likes": []any{}}, nil
}

// deleteAuthor deletes the author, and erases their discussion profile: their posts become deleted
// placeholders with no text.
func (m *MockServerClient) deleteAuthor(authorID string, now int64) (any, error) {
	author, err := m.findAuthor(authorID)
	if err != nil {
		return nil, err
	}
	delete(m.DatabaseStorage.Authors, m.authorKey(authorID))
	if author["name"] == nil {
		return calmlens.JSON{}, nil
	}
	for _, post := range m.DatabaseStorage.Posts {
		if post["projectId"] == m.options.ProjectID && post["authorId"] == authorID && post["status"] != "deleted" {
			post["status"], post["body"], post["removedBy"], post["removal"], post["updatedAt"] = "deleted", "", nil, nil, now
		}
	}
	return calmlens.JSON{}, nil
}
