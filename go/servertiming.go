package calmlens

import (
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ServerTiming is the time the API reports spending on a request, from its Server-Timing
// response header. Subtracting Total from an attempt's Duration leaves the time spent outside
// CalmLens: the network, TLS, sending the request body and the caller's own machine.
type ServerTiming struct {
	// Total is how long the API took to handle the request, from receiving it to responding.
	Total time.Duration
	// Phases holds the named parts of Total the API reports, such as "db", "moderation" or
	// "upload-body" (receiving an upload's body). They can overlap, so they need not add up to
	// Total.
	Phases map[string]time.Duration
	// Cold reports that the request was the first one an API instance handled, which includes
	// starting it.
	Cold bool
}

// parseServerTiming parses a Server-Timing header value as the shared contract fixture
// (testdata/server-timing.json) describes: "total" becomes Total, every other metric with a valid
// duration a phase, and a "cold" metric sets Cold. It returns nil for an empty header or one
// without a valid total, and never panics.
func parseServerTiming(header string) *ServerTiming {
	timing := &ServerTiming{Phases: map[string]time.Duration{}}
	seen, hasTotal := map[string]bool{}, false
	for _, metric := range splitQuoted(header, ',') {
		params := splitQuoted(metric, ';')
		name := trimBlanks(params[0])
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		if name == "cold" {
			timing.Cold = true
			continue
		}
		duration, ok := metricDuration(params[1:])
		switch {
		case !ok:
		case name == "total":
			timing.Total, hasTotal = duration, true
		default:
			timing.Phases[name] = duration
		}
	}
	if !hasTotal {
		return nil
	}
	return timing
}

// splitQuoted splits text at separator outside double-quoted strings, in which a backslash
// escapes the next character.
func splitQuoted(text string, separator byte) []string {
	var parts []string
	start, quoted, escaped := 0, false, false
	for i := 0; i < len(text); i++ {
		switch char := text[i]; {
		case escaped:
			escaped = false
		case quoted && char == '\\':
			escaped = true
		case char == '"':
			quoted = !quoted
		case !quoted && char == separator:
			parts = append(parts, text[start:i])
			start = i + 1
		}
	}
	return append(parts, text[start:])
}

// metricDuration is the duration of a metric's first "dur" parameter, and whether it is valid:
// a plain decimal number of milliseconds.
func metricDuration(params []string) (time.Duration, bool) {
	for _, param := range params {
		key, value, _ := strings.Cut(param, "=")
		if !strings.EqualFold(trimBlanks(key), "dur") {
			continue
		}
		value = trimBlanks(value)
		if !isDecimal(value) {
			return 0, false
		}
		ms, err := strconv.ParseFloat(value, 64)
		if err != nil || ms > float64(math.MaxInt64/int64(time.Millisecond)) {
			return 0, false
		}
		return time.Duration(ms * float64(time.Millisecond)), true
	}
	return 0, false
}

// trimBlanks trims spaces and tabs.
func trimBlanks(text string) string { return strings.Trim(text, " \t") }

// isDecimal reports whether value matches ^[0-9]+(\.[0-9]+)?$.
func isDecimal(value string) bool {
	whole, fraction, hasPoint := strings.Cut(value, ".")
	if whole == "" || (hasPoint && fraction == "") {
		return false
	}
	for _, char := range whole + fraction {
		if char < '0' || char > '9' {
			return false
		}
	}
	return true
}

// clientOverhead is the part of duration spent outside the API, never negative, or nil without
// a server timing.
func clientOverhead(duration time.Duration, timing *ServerTiming) *time.Duration {
	if timing == nil {
		return nil
	}
	overhead := max(duration-timing.Total, 0)
	return &overhead
}

// largestPhases is timing's phases, largest first, at most limit of them.
func largestPhases(timing *ServerTiming, limit int) []string {
	names := make([]string, 0, len(timing.Phases))
	for name := range timing.Phases {
		names = append(names, name)
	}
	sort.Slice(names, func(i, j int) bool {
		if timing.Phases[names[i]] != timing.Phases[names[j]] {
			return timing.Phases[names[i]] > timing.Phases[names[j]]
		}
		return names[i] < names[j]
	})
	return names[:min(len(names), limit)]
}
