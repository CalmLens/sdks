package calmlenstest

import (
	"math"
	"net/http"
	"reflect"
	"regexp"
	"strconv"
	"strings"

	"calmlens.com/go/calmlens"
)

// absentValue marks a field the request didn't send, which zod names undefined.
type absentValue struct{}

// absent is the value validation reports for a field the request didn't send.
var absent any = absentValue{}

// field is object's member key, or absent when object doesn't have it.
func field(object map[string]any, key string) any {
	if value, ok := object[key]; ok {
		return value
	}
	return absent
}

// validationIssue is the one issue a mock refusal reports. Its message is filled in once the
// operation answering the request is known (see apiError.resolveIssue). variant names the reason
// when the API words a field's refusal by reason, such as a name that is too long.
type validationIssue struct {
	path    string
	code    calmlens.ErrorCode
	variant string
	value   any
	key     string
}

// validation is a request the API's schema refuses: validation/invalid-request with HTTP 400,
// listing the field, its issue code (such as validation/too-big) and the API's message for it in
// details.issues. value is what the request sent at path (absent for a missing field), as the API's
// schema saw it.
func validation(code calmlens.ErrorCode, path string, value any) error {
	return &apiError{code: calmlens.CodeValidationInvalidRequest, status: http.StatusBadRequest, issue: &validationIssue{path: path, code: code, value: value}}
}

// validationVariant is validation for a refusal with a known reason (variant), such as too-long,
// reserved, slash, duplicate or too-many; key fills the message's {key}, such as the sort field
// listed twice.
func validationVariant(code calmlens.ErrorCode, path, variant string, value any, key string) error {
	return &apiError{code: calmlens.CodeValidationInvalidRequest, status: http.StatusBadRequest, issue: &validationIssue{path: path, code: code, variant: variant, value: value, key: key}}
}

// unknownField is the API's refusal of an object member its schema doesn't know: the issue is at
// the object's own path (empty for the request itself) and names the member.
func unknownField(parent, key string) error {
	return &apiError{code: calmlens.CodeValidationInvalidRequest, status: http.StatusBadRequest, issue: &validationIssue{path: parent, code: calmlens.CodeValidationUnknownField, value: absent, key: key}}
}

// resolveIssue gives a validation refusal its message and details for the operation answering the
// request, as the API's error reads: `<path>: <message>`, or the message alone for the whole request.
func (e *apiError) resolveIssue(operation string) {
	issue := e.issue
	if issue == nil {
		return
	}
	message := mockValidationIssueMessage(operation, issue.path, issue.code, issue.variant, issue.value, issue.key)
	e.message = message
	if issue.path != "" {
		e.message = issue.path + ": " + message
	}
	e.details = calmlens.JSON{"issues": []any{calmlens.JSON{"path": issue.path, "message": message, "code": issue.code}}}
	e.issue = nil
}

// validationOperations are the operations the message table has entries for.
var validationOperations = func() map[string]bool {
	operations := map[string]bool{}
	for key := range mockValidationMessageIndex {
		operation, _, _ := strings.Cut(key, " ")
		operations[operation] = true
	}
	return operations
}()

// validationOperation is the operation whose request the table lists for a request the mock
// answers: the first of the request's operations the table has, where text.classify and
// assets.classify send assets.create's request.
func validationOperation(operations []string) string {
	for _, operation := range operations {
		if validationOperations[operation] {
			return operation
		}
		if operation == "assets.classify" || operation == "text.classify" {
			return "assets.create"
		}
	}
	if len(operations) > 0 {
		return operations[0]
	}
	return ""
}

var arrayIndex = regexp.MustCompile(`^\d+$`)

// mockValidationIssueMessage is the API's message for the issue code at path in operation's request,
// where value is what was sent there (absent for a missing field) and key the unknown field's name
// for validation/unknown-field, or the sort field listed twice. Array indexes in path match the
// table's `*`. A refusal with a reason (variant) takes that reason's message when the table has
// one, else the field's; a field the table doesn't list gets "Invalid input". A field the API reads
// with z.coerce.number() (mockValidationCoerced) is described as the number it read.
func mockValidationIssueMessage(operation, path string, code calmlens.ErrorCode, variant string, value any, key string) string {
	segments := []string{}
	if path != "" {
		segments = strings.Split(path, ".")
	}
	for i, segment := range segments {
		if arrayIndex.MatchString(segment) {
			segments[i] = "*"
		}
	}
	field := operation + " " + strings.Join(segments, ".")
	index, ok := mockValidationMessageIndex[field+" "+string(code)+" "+variant]
	if !ok || variant == "" {
		if index, ok = mockValidationMessageIndex[field+" "+string(code)]; !ok {
			return "Invalid input"
		}
	}
	if mockValidationCoerced[field] {
		value = coercedNumber(value)
	}
	kind := "number"
	if n, isNumber := jsonNumber(value); isNumber && !math.IsNaN(n) && !math.IsInf(n, 0) && n != math.Trunc(n) {
		kind = "int"
	}
	return strings.NewReplacer("{received}", receivedType(value), "{number}", kind, "{key}", key).Replace(mockValidationMessages[index])
}

// receivedType is zod's name for the type of a decoded JSON value: undefined for a missing one.
func receivedType(value any) string {
	if value == absent {
		return "undefined"
	}
	if value == nil {
		return "null"
	}
	if n, ok := jsonNumber(value); ok {
		if math.IsNaN(n) {
			return "NaN"
		}
		return "number"
	}
	switch reflect.ValueOf(value).Kind() {
	case reflect.String:
		return "string"
	case reflect.Bool:
		return "boolean"
	case reflect.Slice, reflect.Array:
		return "array"
	}
	return "object"
}

// jsonNumber is value as a number, when it is one.
func jsonNumber(value any) (float64, bool) {
	switch n := value.(type) {
	case float64:
		return n, true
	case float32:
		return float64(n), true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	case interface{ Float64() (float64, error) }:
		f, err := n.Float64()
		return f, err == nil
	}
	return 0, false
}

// coercedNumber is value as JavaScript's Number reads it, as z.coerce.number() does: text as a
// number ("" is 0, text that isn't a number NaN), true 1, false and null 0, a number as it is and
// anything else NaN.
func coercedNumber(value any) float64 {
	if n, ok := jsonNumber(value); ok {
		return n
	}
	switch v := value.(type) {
	case nil:
		return 0
	case bool:
		if v {
			return 1
		}
		return 0
	case string:
		trimmed := strings.TrimSpace(v)
		switch strings.TrimPrefix(strings.TrimPrefix(trimmed, "+"), "-") {
		case "":
			if trimmed == "" {
				return 0
			}
		case "Infinity":
			if strings.HasPrefix(trimmed, "-") {
				return math.Inf(-1)
			}
			return math.Inf(1)
		}
		if n, ok := queryNumber(trimmed); ok {
			return n
		}
	}
	return math.NaN()
}

var decimalNumber = regexp.MustCompile(`^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$`)

// queryNumber reads a query value as the API's query coercion does (JavaScript's Number): a
// finite number from a decimal, or a 0x, 0o or 0b integer, with surrounding whitespace. A value it
// can't read stays the string sent, and so does one the field then refuses as the wrong type, such
// as a fraction where a whole number is required: the API reports the string.
func queryNumber(value string) (float64, bool) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return 0, false
	}
	if len(trimmed) > 2 && trimmed[0] == '0' {
		base := map[byte]int{'x': 16, 'X': 16, 'o': 8, 'O': 8, 'b': 2, 'B': 2}[trimmed[1]]
		if base != 0 {
			n, err := strconv.ParseUint(trimmed[2:], base, 64)
			return float64(n), err == nil
		}
	}
	if !decimalNumber.MatchString(trimmed) {
		return 0, false
	}
	n, err := strconv.ParseFloat(trimmed, 64)
	return n, err == nil && !math.IsInf(n, 0)
}
