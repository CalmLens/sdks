package calmlens

import (
	"regexp"
	"slices"
	"strings"

	"calmlens.com/go/calmlens/internal/contract"
)

// A file type is an asset type ("image"), a MIME type ("image/png", "image/*") or a file extension
// (".pdf"), lower-case, as in an uploader's AllowedContentTypes and ByType. Client tokens check
// theirs with isFileType; only calmlenstest's in-memory API matches files against them (through
// the contract package), as the API does.

// fileAssetTypes are the asset types that are file types.
var fileAssetTypes = []AssetType{
	AssetTypeImage, AssetTypeVideo, AssetTypeAudio, AssetTypePlaintextDocument, AssetTypeMultimediaDocument,
}

var fileTypeMIMEPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9!#$&^_.+-]*/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)$`)

func isFileAssetType(value string) bool { return slices.Contains(fileAssetTypes, AssetType(value)) }

// isFileType reports whether value, lower-cased, names a file type.
func isFileType(value string) bool {
	_, isExtension := fileExtensions[value]
	return isExtension || isFileAssetType(value) || fileTypeMIMEPattern.MatchString(value)
}

// splitFileTypes returns the distinct entries of a comma-separated list of file types, lower-cased.
func splitFileTypes(accept string) []string {
	types := []string{}
	for _, part := range strings.Split(accept, ",") {
		if fileType := strings.ToLower(strings.TrimSpace(part)); fileType != "" && !slices.Contains(types, fileType) {
			types = append(types, fileType)
		}
	}
	return types
}

// canonicalMimeType is a MIME type lower-cased, without parameters, by its usual name.
func canonicalMimeType(mimeType string) string {
	mime := normalizeUploadMimeType(mimeType)
	if usual, isAlias := mimeAliases[mime]; isAlias {
		return usual
	}
	return mime
}

// mimeAssetType is the asset type of files of a canonical MIME type, or "" when it is none of
// fileAssetTypes: a web page, or a type the API refuses.
func mimeAssetType(mime string) AssetType {
	family, _, _ := strings.Cut(mime, "/")
	switch {
	case strings.HasPrefix(mime, "text/html"):
		return ""
	case family == "image", family == "video", family == "audio":
		return AssetType(family)
	case slices.Contains(uploadMimeDocuments, mime):
		return AssetTypeMultimediaDocument
	case acceptedUploadMimeType(mime):
		return AssetTypePlaintextDocument
	}
	return ""
}

// matchesFileType reports whether a file of this MIME type is of the file type.
func matchesFileType(fileType, mimeType string) bool {
	mime := canonicalMimeType(mimeType)
	if isFileAssetType(fileType) {
		return string(mimeAssetType(mime)) == fileType
	}
	if family, isFamily := strings.CutSuffix(fileType, "/*"); isFamily {
		mimeFamily, _, _ := strings.Cut(mime, "/")
		return mimeFamily == family
	}
	if extensionMime, isExtension := fileExtensions[fileType]; isExtension {
		return extensionMime == mime
	}
	return canonicalMimeType(fileType) == mime
}

// matchesAccept reports whether a file of this MIME type is of any file type in a comma-separated
// list.
func matchesAccept(accept, mimeType string) bool {
	return slices.ContainsFunc(splitFileTypes(accept), func(fileType string) bool { return matchesFileType(fileType, mimeType) })
}

// largestByFileType returns the value that applies to a file of this MIME type, among values by
// file type: that of the closest type (an extension or MIME type, then "image/*", then "image"),
// and the largest where two are as close. ok is false when no type matches.
func largestByFileType(values map[string]float64, mimeType string) (largest float64, ok bool) {
	closest := 0
	for fileType, value := range values {
		if !matchesFileType(fileType, mimeType) {
			continue
		}
		rank := 2
		if isFileAssetType(fileType) {
			rank = 0
		} else if strings.HasSuffix(fileType, "/*") {
			rank = 1
		}
		if !ok || rank > closest || rank == closest && value > largest {
			largest, closest, ok = value, rank, true
		}
	}
	return largest, ok
}

func init() {
	contract.MatchesFileType = matchesFileType
	contract.MatchesAccept = matchesAccept
	contract.LargestByFileType = largestByFileType
}
