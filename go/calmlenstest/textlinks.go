package calmlenstest

import (
	"regexp"
	"strings"
)

// The links in a text asset, read as the API's link detection reads them (its
// textLinkDetection(collectLinks([], text))): web links, www. hosts and bare hosts on a real or
// test top-level domain, never email addresses, with https:// added where the scheme was left out,
// links OCR or a line break split joined first, and each link listed once.
// testdata/text-links.json checks this reading against the API's own.
//
// The API's patterns are JavaScript's: ASCII word characters and boundaries, case-insensitive for
// ASCII letters only, and JavaScript's whitespace. RE2 folds other letters into a-z under (?i)
// and has no lookahead, so these patterns spell out their letters' cases, and the rule a line's
// next link starts a link of its own is checked in code.

const (
	// The characters JavaScript's \s matches.
	jsSpace = `\t\n\x0B\f\r \x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}`
	// A character a link can hold.
	linkChar = "[^" + jsSpace + `<>"'` + "`]"
	// A scheme or www., any case.
	linkStart = `(?:[hH][tT][tT][pP][sS]?://|[wW][wW][wW]\.)`
	linkHost  = `((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+([xX][nN]--[a-zA-Z0-9-]{1,59}|[a-zA-Z]{2,63}))`
	linkRule  = `\b` + linkStart + linkChar + `+|\b` + linkHost + `\b(/` + linkChar + `*)?`
	// The most links a text asset lists.
	maxTextAssetLinks = 1000
)

var (
	// An email first, so neither its local part nor its domain is read as a bare host. Without an
	// @ no email can match, and skipping that alternative keeps a long run of letters from taking
	// time quadratic in its length.
	linkOrEmail         = regexp.MustCompile(`([\w.%+-]+@[\w-]+(?:\.[\w-]+)+)|` + linkRule)
	linkOnly            = regexp.MustCompile(`()` + linkRule)
	trailingPunctuation = regexp.MustCompile(`[.,;:!?)\]}'"]+$`)
	schemePrefix        = regexp.MustCompile(`^[hH][tT][tT][pP][sS]?://`)
	wwwPrefix           = regexp.MustCompile(`^[wW][wW][wW]\.`)
	unfinishedLinkEnd   = regexp.MustCompile(`[-/_?=&#%~+]$`)
	splitScheme         = regexp.MustCompile(`\b([hH][tT][tT][pP][sS]?):[` + jsSpace + `]*//[` + jsSpace + `]*`)
	splitAfterDot       = regexp.MustCompile(`\b(` + linkStart + `[a-zA-Z0-9-]+)\.[` + jsSpace + `]+([a-zA-Z0-9-]+)`)
	splitBeforeDot      = regexp.MustCompile(`\b(` + linkStart + linkChar + `*[a-zA-Z0-9-])[` + jsSpace + `]+\.([a-zA-Z0-9-]+)`)
	// A link, a line break and the next line's start; whether the link starts at a word boundary
	// and the next line doesn't start a link of its own are checked by joinWrappedLinks.
	wrappedLinkLine = regexp.MustCompile(`(` + linkStart + linkChar + `*)[ \t]*\n[ \t]*([a-zA-Z0-9]` + linkChar + `*)`)
	// Reserved for documentation and testing (RFC 2606, RFC 6761).
	reservedTestDomains = map[string]bool{"example": true, "test": true}
	// Top-level domains that are also file extensions: a link only with a path or a subdomain.
	fileExtensionDomains = map[string]bool{"md": true, "mov": true, "py": true, "rs": true, "sh": true, "zip": true}
	topLevelDomains      = func() map[string]bool {
		domains := map[string]bool{}
		for _, domain := range strings.Fields(mockTopLevelDomains) {
			domains[domain] = true
		}
		return domains
	}()
)

// textLinks is the links the API's link detection lists for a text asset with this text.
func textLinks(text string) []string {
	// Every link, and every split one joined, holds a . or a :; without either a text has none,
	// which spares RE2 a scan of a long text, such as a large upload's.
	if !strings.ContainsAny(text, ".:") {
		return []string{}
	}
	repaired := repairSplitLinks(text)
	pattern := linkOnly
	if strings.Contains(repaired, "@") {
		pattern = linkOrEmail
	}
	seen := map[string]bool{}
	links := []string{}
	for _, match := range pattern.FindAllStringSubmatchIndex(repaired, -1) {
		group := func(index int) string {
			if match[2*index] < 0 {
				return ""
			}
			return repaired[match[2*index]:match[2*index+1]]
		}
		if group(1) != "" {
			continue
		}
		if host, tld := group(2), group(3); host != "" && tld != "" && !isBareHostLink(host, tld, group(4)) {
			continue
		}
		link := trailingPunctuation.ReplaceAllString(repaired[match[0]:match[1]], "")
		url := link
		if !schemePrefix.MatchString(link) {
			url = "https://" + link
		}
		if key := strings.ToLower(url); !seen[key] {
			seen[key] = true
			links = append(links, url)
		}
	}
	if len(links) > maxTextAssetLinks {
		links = links[:maxTextAssetLinks]
	}
	return links
}

func knownDomain(domain string) bool { return topLevelDomains[domain] || reservedTestDomains[domain] }

// isBareHostLink reports whether a bare host (no scheme or www.) is a link.
func isBareHostLink(host, tld, path string) bool {
	domain := strings.ToLower(tld)
	// Hello.World is a sentence missing its space, not a host.
	if tld != domain && tld != strings.ToUpper(tld) {
		return false
	}
	if !knownDomain(domain) {
		return false
	}
	return !fileExtensionDomains[domain] || path != "" || len(strings.Split(host, ".")) > 2
}

// isUnfinishedLink reports whether link stops partway: it ends on a joining character or its host
// lacks a top-level domain.
func isUnfinishedLink(link string) bool {
	if unfinishedLinkEnd.MatchString(link) {
		return true
	}
	rest := trailingPunctuation.ReplaceAllString(schemePrefix.ReplaceAllString(link, ""), "")
	if strings.ContainsAny(rest, "/?#") {
		return false
	}
	labels := strings.Split(wwwPrefix.ReplaceAllString(rest, ""), ".")
	return len(labels) < 2 || !knownDomain(strings.ToLower(labels[len(labels)-1]))
}

// repairSplitLinks is text with the links OCR split around punctuation, or a line ends partway
// through, joined.
func repairSplitLinks(text string) string {
	repaired := splitScheme.ReplaceAllString(text, "${1}://")
	repaired = splitAfterDot.ReplaceAllString(repaired, "${1}.${2}")
	repaired = splitBeforeDot.ReplaceAllString(repaired, "${1}.${2}")
	// Again until nothing joins, for a link wrapped over more than two lines.
	for {
		joined := joinWrappedLinks(repaired)
		if joined == repaired {
			return repaired
		}
		repaired = joined
	}
}

// joinWrappedLinks joins each unfinished link at a line's end with the next line's start, in one
// pass, as JavaScript's replace does: a candidate that doesn't start at a word boundary, or whose
// next line starts a link of its own, is passed over for the next one after its start.
func joinWrappedLinks(text string) string {
	var out strings.Builder
	copied, from := 0, 0
	for from < len(text) {
		match := wrappedLinkLine.FindStringSubmatchIndex(text[from:])
		if match == nil {
			break
		}
		for index := range match {
			match[index] += from
		}
		start, end := match[0], match[1]
		link, rest := text[match[2]:match[3]], text[match[4]:match[5]]
		if (start > 0 && isASCIIWordByte(text[start-1])) || startsLink(rest) {
			from = start + 1
			continue
		}
		out.WriteString(text[copied:start])
		if isUnfinishedLink(link) {
			out.WriteString(link + rest)
		} else {
			out.WriteString(text[start:end])
		}
		copied, from = end, end
	}
	out.WriteString(text[copied:])
	return out.String()
}

func isASCIIWordByte(b byte) bool {
	return b == '_' || b >= '0' && b <= '9' || b >= 'a' && b <= 'z' || b >= 'A' && b <= 'Z'
}

// startsLink reports whether s starts with http:, https: or www., any case.
func startsLink(s string) bool {
	lower := strings.ToLower(s[:min(len(s), 6)])
	return strings.HasPrefix(lower, "http:") || strings.HasPrefix(lower, "https:") || strings.HasPrefix(lower, "www.")
}
