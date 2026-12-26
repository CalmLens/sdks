package calmlens

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"sync"
)

// parallelParts is how many parts of one upload the SDK sends at once.
const parallelParts = 4

// uploadParts is what an unfinished multipart upload has received (GET /v1/assets/{id}/parts).
type uploadParts struct {
	Parts []struct {
		PartNumber int     `json:"partNumber"`
		SHA256     *string `json:"sha256"`
	} `json:"parts"`
}

// sha256Hex is the SHA-256 checksum of what reader has left, as the API takes it.
func sha256Hex(reader io.Reader) (string, error) {
	digest := sha256.New()
	if _, err := io.Copy(digest, reader); err != nil {
		return "", argumentError("Could not read the content to upload", err)
	}
	return hex.EncodeToString(digest.Sum(nil)), nil
}

// sendPartsTogether sends parts 2 and later of an upload started with parallelParts, several at
// once and each with its checksum, and returns the completed asset. A resumed upload sends only the
// parts the API doesn't have. The first failure stops the rest.
func (s *AssetsService) sendPartsTogether(ctx context.Context, assetID string, src *source, key string, resumed bool) (*Asset, error) {
	partSize := s.c.options.PartSizeBytes
	count := int((src.size + partSize - 1) / partSize)
	received := map[int]string{}
	if resumed {
		path, err := resourcePath("assets", assetID, "/parts")
		if err != nil {
			return nil, err
		}
		var stored uploadParts
		if err := s.c.send(asOperation(ctx, "assets.uploadPart"), call{method: http.MethodGet, path: path}, &stored); err != nil {
			return s.finishedUpload(ctx, assetID, err)
		}
		for _, part := range stored.Parts {
			sum := ""
			if part.SHA256 != nil {
				sum = *part.SHA256
			}
			received[part.PartNumber] = sum
		}
	}

	sending, stop := context.WithCancel(ctx)
	defer stop()
	numbers := make(chan int)
	var mu sync.Mutex
	var completed *Asset
	var failure error
	var workers sync.WaitGroup
	for range min(parallelParts, count-1) {
		workers.Add(1)
		go func() {
			defer workers.Done()
			for n := range numbers {
				asset, err := s.sendPart(sending, assetID, src, n, n == count, key, received)
				mu.Lock()
				if err != nil && failure == nil {
					failure = err
					stop()
				}
				if asset != nil && asset.Upload.Status == UploadStatusCompleted {
					completed = asset
				}
				mu.Unlock()
			}
		}()
	}
feed:
	for n := 2; n <= count; n++ {
		select {
		case numbers <- n:
		case <-sending.Done():
			break feed
		}
	}
	close(numbers)
	workers.Wait()
	if completed != nil {
		return completed, nil
	}
	if failure == nil && ctx.Err() != nil {
		failure = transportError(ctx.Err())
	}
	if failure != nil {
		return s.finishedUpload(ctx, assetID, failure)
	}
	// Every part arrived, but the response that completed the upload was lost.
	return s.Retrieve(ctx, RetrieveAssetOptions{AssetID: assetID})
}

// sendPart sends part n with its checksum, unless the API already has the same part.
func (s *AssetsService) sendPart(ctx context.Context, assetID string, src *source, n int, final bool, key string, received map[int]string) (*Asset, error) {
	sum, err := sha256Hex(src.part(n, s.c.options.PartSizeBytes))
	if err != nil {
		return nil, err
	}
	if stored, ok := received[n]; ok && (stored == "" || stored == sum) {
		return nil, nil
	}
	piece := src.part(n, s.c.options.PartSizeBytes)
	size := piece.Size()
	return s.uploadPart(asOperation(ctx, "assets.uploadPart"), UploadAssetPartOptions{
		AssetID: assetID,
		Part:    Content{Data: piece, SizeInBytes: &size, PartNumber: n, IsFinal: final, SHA256: sum},
		Params:  Params{IdempotencyKey: fmt.Sprintf("%s:part-%d", key, n)},
	})
}

// finishedUpload answers err from an upload the API no longer takes parts for: with the asset
// when the upload has completed, or err.
func (s *AssetsService) finishedUpload(ctx context.Context, assetID string, err error) (*Asset, error) {
	if CodeOf(err) != CodeUploadNotOpen {
		return nil, err
	}
	asset, readErr := s.Retrieve(ctx, RetrieveAssetOptions{AssetID: assetID})
	if readErr != nil || asset.Upload.Status != UploadStatusCompleted {
		return nil, err
	}
	return asset, nil
}
