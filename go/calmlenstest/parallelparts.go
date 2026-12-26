package calmlenstest

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"calmlens.com/go/calmlens"
)

// uploadExpiryMs is how long an unfinished multipart upload takes parts. The mock reports it and
// doesn't model expiry: its uploads stay open.
const uploadExpiryMs = 7 * 24 * 60 * 60 * 1000

var sha256Pattern = regexp.MustCompile("^[0-9a-fA-F]{64}$")

// sentSHA256 is the checksum the query sends as name, in lower case, or "" for none.
func sentSHA256(q url.Values, name string) (string, error) {
	if !q.Has(name) {
		return "", nil
	}
	if !sha256Pattern.MatchString(q.Get(name)) {
		return "", validation("validation/invalid-format", name, q.Get(name))
	}
	return strings.ToLower(q.Get(name)), nil
}

// checkSHA256 refuses data that doesn't have the checksum sent with it, when one was. scope is
// "part" or "file".
func checkSHA256(expected, scope string, data []byte) error {
	if expected == "" {
		return nil
	}
	digest := sha256.Sum256(data)
	if received := hex.EncodeToString(digest[:]); received != expected {
		return &apiError{code: calmlens.CodeUploadChecksumMismatch, status: http.StatusBadRequest, details: calmlens.JSON{"scope": scope, "expected": expected, "received": received}}
	}
	return nil
}

// parallelStart is the size every part but the last has, for an upload started with parallelParts.
func parallelStart(total *int64, declaredSize, received int64) (int64, error) {
	if total == nil || declaredSize < 0 {
		return 0, fail(calmlens.CodeUploadPayloadInvalid)
	}
	if *total <= received {
		return 0, fail(calmlens.CodeUploadSizeMismatch)
	}
	return received, nil
}

// checkParallelPart checks a part of an upload started with parallelParts, which arrive in any
// order. It reports whether the upload has the part already, and whether the part completes it.
func (u *upload) checkParallelPart(stored *StoredContent, part int, size int64, sum string) (repeated, last bool, err error) {
	count := int((*u.totalSize + u.partSize - 1) / u.partSize)
	if part < 1 || part > count {
		failure := fail(calmlens.CodeUploadPartInvalidNumber).(*apiError)
		failure.details = calmlens.JSON{"partCount": count, "receivedPartNumber": part}
		return false, false, failure
	}
	want := u.partSize
	if part == count {
		want = *u.totalSize - int64(count-1)*u.partSize
	}
	if size != want {
		failure := fail(calmlens.CodeUploadSizeMismatch).(*apiError)
		failure.details = calmlens.JSON{"expectedSizeInBytes": want, "receivedSizeInBytes": size}
		return false, false, failure
	}
	if _, repeated = stored.Parts[part]; repeated {
		if sum != "" && u.checksums[part] != "" && sum != u.checksums[part] {
			failure := fail(calmlens.CodeUploadPartConflict).(*apiError)
			failure.details = calmlens.JSON{"partNumber": part}
			return true, false, failure
		}
		return true, false, nil
	}
	return false, len(stored.Parts)+1 == count, nil
}

// joined is the whole file: the parts received, in order.
func (c *StoredContent) joined() []byte {
	numbers := make([]int, 0, len(c.Parts))
	for number := range c.Parts {
		numbers = append(numbers, number)
	}
	slices.Sort(numbers)
	data := []byte{}
	for _, number := range numbers {
		data = append(data, c.Parts[number]...)
	}
	return data
}

// listParts answers GET /assets/{id}/parts: what an unfinished multipart upload has received.
func (m *MockServerClient) listParts(a calmlens.JSON, id string) (any, error) {
	state, stored := m.uploads[id], m.ImageStorage.Content[id]
	if state == nil || stored == nil {
		return nil, fail(calmlens.CodeUploadNotOpen)
	}
	parts := []any{}
	numbers := make([]int, 0, len(stored.Parts))
	for part := range stored.Parts {
		numbers = append(numbers, part)
	}
	slices.Sort(numbers)
	for _, part := range numbers {
		var sum any
		if state.checksums[part] != "" {
			sum = state.checksums[part]
		}
		parts = append(parts, calmlens.JSON{"partNumber": part, "sizeInBytes": len(stored.Parts[part]), "sha256": sum})
	}
	var total any
	if state.totalSize != nil {
		total = *state.totalSize
	}
	return calmlens.JSON{"assetId": id, "parallel": state.partSize > 0, "partSizeInBytes": len(stored.Parts[1]), "totalSizeInBytes": total, "expiresAt": section(a, "upload")["expiresAt"], "parts": parts}, nil
}
