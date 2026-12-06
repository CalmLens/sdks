package calmlens

import (
	"runtime"
	"strings"
)

// Version is the SDK version. Go modules are versioned by their release tag, so this
// constant is the single source for the version the SDK reports; it matches the tag of
// each release.
const Version = "0.47.0"

// userAgent identifies the SDK and its runtime, e.g. "calmlens-go/0.1.0 (go/1.22.5)".
var userAgent = "calmlens-go/" + Version + " (" + runtimeName(runtime.Version()) + ")"

// clientHeader is the X-CalmLens-Client every request sends: the SDK's name and version, as in
// its User-Agent, e.g. "calmlens-go/0.1.0".
const clientHeader = "calmlens-go/" + Version

// runtimeName is "go/<version>" for a release toolchain and "go" for a development build.
func runtimeName(version string) string {
	release, ok := strings.CutPrefix(version, "go")
	if !ok || release == "" || strings.ContainsAny(release, " ()") {
		return "go"
	}
	return "go/" + release
}
