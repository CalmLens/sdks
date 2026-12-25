// Package contract lets calmlenstest apply the calmlens package's own copies of the API's rules,
// so its in-memory API refuses what the API and CDN refuse: transform selectors and options, and
// upload MIME types and file types. It is internal: only packages of this module can use it.
package contract

// CheckTransformOptions returns the dotted keys of options the transform schema doesn't know and
// those whose values it refuses (or that are required and missing); the calmlens package installs it.
var CheckTransformOptions func(options map[string]any) (unknownKeys, invalidKeys []string)

// IsTransformColourKey reports whether a transform option's dotted key (overlays.0.color, with a
// list item's index) holds a colour; the calmlens package installs it from its generated colour keys.
var IsTransformColourKey func(key string) bool

// ParseTransformSelector reads a CDN selector (the path after the resource, still
// percent-encoded) as the CDN does, returning its lens and options (nil when it has none), or ok
// false when the CDN refuses it as transform/invalid; the calmlens package installs it.
var ParseTransformSelector func(selector string) (lens string, options map[string]any, ok bool)

// AcceptedUploadMimeType reports whether the API accepts an upload of mimeType; the calmlens
// package installs it.
var AcceptedUploadMimeType func(mimeType string) bool

// MatchesFileType reports whether a file of mimeType is of a file type: an asset type, a MIME type
// or an extension; the calmlens package installs it.
var MatchesFileType func(fileType, mimeType string) bool

// MatchesAccept reports whether a file of mimeType is of any file type in a comma-separated list;
// the calmlens package installs it.
var MatchesAccept func(accept, mimeType string) bool

// LargestByFileType returns the value of the closest file type to a file of mimeType, or ok false
// when none matches; the calmlens package installs it.
var LargestByFileType func(values map[string]float64, mimeType string) (largest float64, ok bool)
