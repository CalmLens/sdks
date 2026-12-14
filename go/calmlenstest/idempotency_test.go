package calmlenstest

import (
	"context"
	"fmt"
	"testing"

	"calmlens.com/go/calmlens"
)

// Like the API, every write honours an Idempotency-Key: a repeat replays the first response, and
// the same key on a different request is refused.
func TestMockReplaysEveryKeyedWrite(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	create := func(name string) (*calmlens.Folder, error) {
		return c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: name, Params: calmlens.Params{IdempotencyKey: "folder-1"}})
	}
	first, err := create("Photos")
	if err != nil {
		t.Fatal(err)
	}
	again, err := create("Photos")
	if err != nil || again.ID != first.ID || again.LastResponse.StatusCode != 201 || again.LastResponse.Header.Get("Idempotent-Replayed") != "true" {
		t.Fatal(again, err)
	}
	if len(c.DatabaseStorage.Folders) != 1 {
		t.Fatal(c.DatabaseStorage.Folders)
	}
	if _, err = create("Videos"); calmlens.CodeOf(err) != calmlens.CodeIdempotencyKeyReused {
		t.Fatal(err)
	}

	// A keyed DELETE runs once: its repeat replays the first answer instead of finding no folder.
	remove := calmlens.FolderIDOptions{FolderID: first.ID, Params: calmlens.Params{IdempotencyKey: "remove-1"}}
	if err = c.Folders.Delete(ctx, remove); err != nil {
		t.Fatal(err)
	}
	if err = c.Folders.Delete(ctx, remove); err != nil {
		t.Fatal(err)
	}
	if err = c.Folders.Delete(ctx, calmlens.FolderIDOptions{FolderID: first.ID}); calmlens.CodeOf(err) != calmlens.CodeFolderNotFound {
		t.Fatal(err)
	}
}

// A keyed write that fails transiently is retried with the same key, so it runs once.
func TestClientRetriesAKeyedFolderCreate(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err = c.FailNextRequest(RequestFailure{Code: calmlens.CodeServerInternalError, Operation: "folders.create"}); err != nil {
		t.Fatal(err)
	}
	folder, err := c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Photos", Params: calmlens.Params{IdempotencyKey: "folder-1", MaxRetries: calmlens.Ptr(1)}})
	if err != nil || len(c.DatabaseStorage.Folders) != 1 || folder.LastResponse.IdempotencyKey != "folder-1" {
		t.Fatal(folder, err)
	}
	if err = c.FailNextRequest(RequestFailure{Code: calmlens.CodeServerInternalError, Operation: "folders.create"}); err != nil {
		t.Fatal(err)
	}
	if _, err = c.Folders.Create(ctx, calmlens.CreateFolderOptions{Name: "Videos", Params: calmlens.Params{MaxRetries: calmlens.Ptr(1)}}); calmlens.CodeOf(err) != calmlens.CodeServerInternalError {
		t.Fatal(err)
	}
}

// Lenses.Ensure sends more lenses than one request takes in several, each with a key of its own.
func TestEnsureLensesKeysEachRequest(t *testing.T) {
	c, err := NewServerClient(Options{})
	if err != nil {
		t.Fatal(err)
	}
	lenses := make([]calmlens.EnsureLensOptions, calmlens.EnsureLensesMaxPerRequest+1)
	for i := range lenses {
		lenses[i] = calmlens.EnsureLensOptions{Identifier: fmt.Sprintf("lens-%d", i), Name: "Lens", Type: calmlens.LensTypeImage, Transform: calmlens.JSON{"width": 100}}
	}
	if _, err = c.Lenses.Ensure(context.Background(), calmlens.EnsureLensesOptions{Lenses: lenses, Params: calmlens.Params{IdempotencyKey: "lenses-1"}}); err != nil {
		t.Fatal(err)
	}
	keys := []string{}
	for _, request := range c.Requests() {
		keys = append(keys, request.Header.Get("Idempotency-Key"))
	}
	if fmt.Sprint(keys) != "[lenses-1:chunk-1 lenses-1:chunk-2]" {
		t.Fatal(keys)
	}
}
