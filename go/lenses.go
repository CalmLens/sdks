package calmlens

import (
	"context"
	"encoding/json"
	"fmt"
)

// LensesService manages the project's lenses: named image transforms the CDN applies at
// "/@<identifier>". The CDN serves files made with each lens's current definition. Ensure
// creates or changes lenses by identifier, for applications that declare theirs in code.
type LensesService struct{ c *ServerClient }

// Ensure creates each lens, or changes it to the definition sent, by identifier. An unchanged lens
// is returned as it is, so applications can send their lenses every time they start. Definitions
// are cached per client: repeated and concurrent calls with the same definitions are sent once,
// until Lenses.Create, Lenses.Update or Lenses.Delete changes the lens. More than
// EnsureLensesMaxPerRequest new definitions are sent in consecutive requests, in order; with
// Params.IdempotencyKey, request n of those carries "<key>:chunk-<n>", so the key can have at most
// 240 characters.
func (s *LensesService) Ensure(ctx context.Context, options EnsureLensesOptions) ([]Lens, error) {
	ctx, paramsErr := withCall(ctx, "lenses.ensure", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	// A key belongs to one request: when the lenses take several, request n carries
	// "<key>:chunk-<n>".
	baseKey := paramsOf(ctx).IdempotencyKey
	ctx = withoutIdempotencyKey(ctx)
	if len(options.Lenses) == 0 {
		return nil, invalid(CodeSDKInvalidArgument, "At least one lens is required")
	}
	keys := make([]string, len(options.Lenses))
	for i, lens := range options.Lenses {
		if lens.Identifier == "" {
			return nil, invalid(CodeSDKInvalidArgument, "Lens identifier is required")
		}
		// A lens sent without Active is served, so both spellings are one definition.
		if lens.Active == nil {
			lens.Active = Ptr(true)
		}
		encoded, err := json.Marshal(lens)
		if err != nil {
			return nil, argumentError("Could not encode the lens", err)
		}
		keys[i] = string(encoded)
	}
	cache := s.c.lenses
	select {
	case cache.lock <- struct{}{}:
	case <-ctx.Done():
		return nil, transportError(ctx.Err())
	}
	defer func() { <-cache.lock }()
	missing := []EnsureLensOptions{}
	missingKeys := []string{}
	seen := map[string]bool{}
	for i, key := range keys {
		if _, ok := cache.lenses[key]; !ok && !seen[key] {
			missing = append(missing, options.Lenses[i])
			missingKeys = append(missingKeys, key)
			seen[key] = true
		}
	}
	resolved := map[string]Lens{}
	for key, lens := range cache.lenses {
		resolved[key] = lens
	}
	split := len(missing) > EnsureLensesMaxPerRequest
	if split && len(baseKey) > maxSplitIdempotencyKeyLength {
		return nil, invalid(CodeSDKInvalidArgument, fmt.Sprintf("IdempotencyKey can have at most %d characters for lenses sent in several requests", maxSplitIdempotencyKeyLength))
	}
	for start := 0; start < len(missing); start += EnsureLensesMaxPerRequest {
		end := min(start+EnsureLensesMaxPerRequest, len(missing))
		chunk, chunkKeys := missing[start:end], missingKeys[start:end]
		var response struct {
			Lenses []Lens `json:"lenses"`
		}
		key := baseKey
		if key != "" && split {
			key = fmt.Sprintf("%s:chunk-%d", baseKey, start/EnsureLensesMaxPerRequest+1)
		}
		err := s.c.send(ctx, call{method: "PUT", path: s.c.project("lenses"), body: EnsureLensesOptions{Lenses: chunk}, idempotencyKey: key}, &response)
		if err != nil {
			return nil, err
		}
		if len(response.Lenses) != len(chunk) {
			return nil, invalid(CodeSDKInvalidResponse, "Unexpected lens response")
		}
		for i, lens := range response.Lenses {
			if lens.Identifier != chunk[i].Identifier {
				return nil, invalid(CodeSDKInvalidResponse, "Unexpected lens identifier")
			}
		}
		for i, lens := range response.Lenses {
			for key, old := range cache.lenses {
				if old.Identifier == lens.Identifier {
					delete(cache.lenses, key)
				}
			}
			cache.lenses[chunkKeys[i]] = lens
			resolved[chunkKeys[i]] = lens
		}
	}
	result := make([]Lens, len(keys))
	for i, key := range keys {
		result[i] = resolved[key]
	}
	// Do not let callers mutate cached transform options through returned maps.
	encoded, err := json.Marshal(result)
	if err != nil {
		return nil, &Error{Code: CodeSDKInvalidResponse, Message: "Could not copy lenses", Cause: err}
	}
	var cloned []Lens
	if err = decodeJSON(encoded, &cloned); err != nil {
		return nil, &Error{Code: CodeSDKInvalidResponse, Message: "Could not copy lenses", Cause: err}
	}
	return cloned, nil
}

// List returns one page of the project's lenses, newest first unless options.Sort says
// otherwise. The built-in lenses are always available and aren't listed. Use ListAll to iterate
// over every page.
func (s *LensesService) List(ctx context.Context, options ListLensesOptions) (*LensPage, error) {
	ctx, paramsErr := withCall(ctx, "lenses.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result LensPage
	if err = s.c.request(ctx, "GET", s.c.project("lenses"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Create creates a lens. Its identifier must be new to the project; otherwise it fails with
// CodeLensIdentifierTaken.
func (s *LensesService) Create(ctx context.Context, options CreateLensOptions) (*Lens, error) {
	ctx, paramsErr := withCall(ctx, "lenses.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result Lens
	if err := s.c.request(ctx, "POST", s.c.project("lenses"), nil, options, &result); err != nil {
		return nil, err
	}
	s.forget(func(cached Lens) bool { return cached.Identifier == result.Identifier })
	return &result, nil
}

// Retrieve returns one of the project's lenses by ID.
func (s *LensesService) Retrieve(ctx context.Context, options LensIDOptions) (*Lens, error) {
	ctx, paramsErr := withCall(ctx, "lenses.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.lensRequest(ctx, "GET", options.LensID, nil)
}

// Update changes a lens's name, description, type, transform or whether the CDN serves it. The
// CDN serves the new transform from then on.
func (s *LensesService) Update(ctx context.Context, options UpdateLensOptions) (*Lens, error) {
	ctx, paramsErr := withCall(ctx, "lenses.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	lens, err := s.lensRequest(ctx, "PATCH", options.LensID, options)
	if err != nil {
		return nil, err
	}
	s.forget(func(cached Lens) bool { return cached.ID == lens.ID })
	return lens, nil
}

// Delete deletes a lens. URLs that select it stop being served; files the CDN already
// delivered may stay in caches until they expire.
func (s *LensesService) Delete(ctx context.Context, options LensIDOptions) error {
	ctx, paramsErr := withCall(ctx, "lenses.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("lenses", options.LensID, "")
	if err != nil {
		return err
	}
	if err = s.c.request(ctx, "DELETE", path, nil, nil, nil); err != nil {
		return err
	}
	s.forget(func(cached Lens) bool { return cached.ID == options.LensID })
	return nil
}

func (s *LensesService) lensRequest(ctx context.Context, method, id string, body any) (*Lens, error) {
	path, err := resourcePath("lenses", id, "")
	if err != nil {
		return nil, err
	}
	var result Lens
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// forget drops the definitions Ensure cached for a lens changed here, so the next ensure
// sends its definition again.
func (s *LensesService) forget(matches func(Lens) bool) {
	cache := s.c.lenses
	cache.lock <- struct{}{}
	defer func() { <-cache.lock }()
	for key, cached := range cache.lenses {
		if matches(cached) {
			delete(cache.lenses, key)
		}
	}
}
