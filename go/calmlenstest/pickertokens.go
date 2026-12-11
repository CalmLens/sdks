package calmlenstest

import (
	"crypto/rand"
	"encoding/hex"
	"regexp"
	"strings"
	"unicode/utf16"

	"calmlens.com/go/calmlens"
)

// Picker token limits, as PickerToken.ts sets them.
const (
	pickerTokenPrefix            = "clpt_"
	pickerTokenDefaultTTLSeconds = 600
	pickerTokenMaxTTLSeconds     = 3600
	pickerAcceptMaxLength        = 500
	pickerAcceptMaxTypes         = 20
)

// pickerMIMEPattern is one MIME type or pattern of an accept list, such as image/* or video/mp4.
var pickerMIMEPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9!#$&^_.+-]*/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)$`)

// validPickerAccept is whether accept is 1 to 20 MIME types or patterns, comma-separated, as
// parsePickerAccept reads it: trimmed, lower-cased, blanks and repeats dropped. File extensions
// such as .jpg aren't taken.
func validPickerAccept(accept string) bool {
	seen := map[string]bool{}
	for _, part := range strings.Split(accept, ",") {
		if kind := strings.ToLower(strings.TrimSpace(part)); kind != "" {
			if !pickerMIMEPattern.MatchString(kind) {
				return false
			}
			seen[kind] = true
		}
	}
	return len(seen) > 0 && len(seen) <= pickerAcceptMaxTypes
}

// createPickerToken answers POST /sites/:siteId/picker-tokens as PickerApi.ts checks it: the
// lifetime (an hour at most, 10 minutes by default), a folder of the project and MIME types. The
// token is the mock's own, clpt_mock. and random hex; nothing serves the picker's list from it.
func (m *MockServerClient) createPickerToken(siteID string, body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", []string{"expiresInSeconds", "folderId", "accept"}); err != nil {
		return nil, err
	}
	lifetime := int64(pickerTokenDefaultTTLSeconds)
	if value, sent := body["expiresInSeconds"]; sent {
		if err := checkInteger(value, "expiresInSeconds", 1, pickerTokenMaxTTLSeconds); err != nil {
			return nil, err
		}
		lifetime = int64(value.(float64))
	}
	folderID, folderSent := body["folderId"]
	if folderSent {
		id, isText := folderID.(string)
		if !isText {
			return nil, validation("validation/invalid-type", "folderId", folderID)
		}
		if !folderIDPattern.MatchString(id) {
			return nil, validation("validation/invalid-format", "folderId", folderID)
		}
	}
	if value, sent := body["accept"]; sent {
		accept, isText := value.(string)
		switch {
		case !isText:
			return nil, validation("validation/invalid-type", "accept", value)
		case len(utf16.Encode([]rune(accept))) > pickerAcceptMaxLength:
			return nil, validation("validation/too-big", "accept", value)
		case !validPickerAccept(accept):
			return nil, validation("validation/invalid-format", "accept", value)
		}
	}
	if _, err := m.findSite(siteID); err != nil {
		return nil, err
	}
	if folderSent {
		if _, err := m.folder(folderID.(string)); err != nil {
			return nil, err
		}
	}
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		return nil, err
	}
	return calmlens.JSON{
		"token":     pickerTokenPrefix + "mock." + hex.EncodeToString(random),
		"expiresAt": now + lifetime*1000,
	}, nil
}
