// sdk-e2e is a JSON-lines adapter for the shared backend SDK tests.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	sdk "calmlens.com/go/calmlens"
)

type command struct {
	UploadURL  string
	Operation  string
	Options    json.RawMessage
	APIKey     string
	ProjectID  string
	BaseURL    string
	CDNBaseURL string
}

func decode[T any](raw json.RawMessage, call func(T) (any, error)) (any, error) {
	var options T
	if err := json.Unmarshal(raw, &options); err != nil {
		return nil, err
	}
	return call(options)
}

func invoke(c *sdk.ServerClient, cmd command) (any, error) {
	ctx := context.Background()
	switch cmd.Operation {
	case "text.classify":
		return decode(cmd.Options, func(o sdk.ClassifyTextOptions) (any, error) { return c.Text.Classify(ctx, o) })
	case "assets.create", "assets.classify":
		return decode(cmd.Options, func(options sdk.SubmitAssetOptions) (any, error) {
			var content struct {
				Content *sdk.Content
				Part    *sdk.Content
			}
			if err := json.Unmarshal(cmd.Options, &content); err != nil {
				return nil, err
			}
			options.Content, options.Part = content.Content, content.Part
			if cmd.UploadURL != "" {
				req, err := http.NewRequestWithContext(ctx, http.MethodGet, cmd.UploadURL, nil)
				if err != nil {
					return nil, err
				}
				res, err := http.DefaultClient.Do(req)
				if err != nil {
					return nil, err
				}
				defer res.Body.Close()
				if res.StatusCode != http.StatusOK {
					return nil, fmt.Errorf("upload relay: %s", res.Status)
				}
				options.Content.Data = res.Body
			}
			if cmd.Operation == "assets.create" {
				return c.Assets.Create(ctx, options)
			}
			return c.Assets.Classify(ctx, options)
		})
	case "assets.retrieve":
		return decode(cmd.Options, func(o sdk.RetrieveAssetOptions) (any, error) {
			o.WaitTimeout *= time.Second
			return c.Assets.Retrieve(ctx, o)
		})
	case "assets.update":
		return decode(cmd.Options, func(o sdk.UpdateAssetOptions) (any, error) { return c.Assets.Update(ctx, o) })
	case "assets.search":
		return decode(cmd.Options, func(o sdk.SearchAssetsOptions) (any, error) { return c.Assets.Search(ctx, o) })
	case "assets.list":
		return decode(cmd.Options, func(o sdk.ListAssetsOptions) (any, error) { return pageOutput(c.Assets.List(ctx, o)) })
	case "assets.listChildren":
		return decode(cmd.Options, func(o sdk.ListAssetChildrenOptions) (any, error) { return pageOutput(c.Assets.ListChildren(ctx, o)) })
	case "assets.listTimeline":
		return decode(cmd.Options, func(o sdk.ListAssetTimelineOptions) (any, error) { return pageOutput(c.Assets.ListTimeline(ctx, o)) })
	case "assets.uploadPart":
		return decode(cmd.Options, func(o sdk.UploadAssetPartOptions) (any, error) { return c.Assets.UploadPart(ctx, o) })
	case "assets.removeContent":
		return decode(cmd.Options, func(o sdk.AssetIDOptions) (any, error) { return c.Assets.RemoveContent(ctx, o) })
	case "assets.delete":
		return decode(cmd.Options, func(o sdk.DeleteAssetOptions) (any, error) { return c.Assets.Delete(ctx, o) })
	case "assets.move":
		return decode(cmd.Options, func(o sdk.MoveAssetOptions) (any, error) { return c.Assets.Move(ctx, o) })
	case "cdn.signAssetUrl":
		return decode(cmd.Options, func(o signAssetURLCommand) (any, error) {
			options := o.SignAssetURLOptions
			options.Transform, options.TransformOptions = o.transform()
			return c.CDN.SignAssetURL(options)
		})
	case "cdn.getAssetUrl":
		return decode(cmd.Options, func(o assetURLCommand) (any, error) {
			options := o.CDNAssetURLOptions
			options.Transform, options.TransformOptions = o.transform()
			return c.CDN.GetAssetURL(options)
		})
	case "cdn.getAssetInfo":
		return decode(cmd.Options, func(o struct {
			URL          string
			ViewerClaims *sdk.ViewerClaims
		}) (any, error) {
			return c.CDN.GetAssetInfo(ctx, o.URL, sdk.GetAssetInfoOptions{ViewerClaims: o.ViewerClaims})
		})
	case "folders.create":
		return decode(cmd.Options, func(o sdk.CreateFolderOptions) (any, error) { return c.Folders.Create(ctx, o) })
	case "folders.retrieve":
		return decode(cmd.Options, func(o sdk.FolderIDOptions) (any, error) { return c.Folders.Retrieve(ctx, o) })
	case "folders.list":
		return decode(cmd.Options, func(o sdk.ListFoldersOptions) (any, error) { return pageOutput(c.Folders.List(ctx, o)) })
	case "folders.delete":
		return decode(cmd.Options, func(o sdk.FolderIDOptions) (any, error) { return nil, c.Folders.Delete(ctx, o) })
	case "cdn.serve":
		return decode(cmd.Options, func(o sdk.CDNServeOptions) (any, error) {
			response, err := c.CDN.Serve(ctx, o)
			if err != nil {
				return nil, err
			}
			defer response.Body.Close()
			body, err := io.ReadAll(response.Body)
			return map[string]any{"status": response.StatusCode, "body": string(body)}, err
		})
	default:
		return nil, fmt.Errorf("unsupported adapter operation: %s", cmd.Operation)
	}
}

// transformOption is a command's transform: a selector string or structured options.
type transformOption struct {
	Transform json.RawMessage `json:"transform"`
}

func (o transformOption) transform() (string, any) {
	var selector string
	if json.Unmarshal(o.Transform, &selector) == nil {
		return selector, nil
	}
	var options map[string]any
	if json.Unmarshal(o.Transform, &options) == nil && options != nil {
		return "", options
	}
	return "", nil
}

// signAssetURLCommand holds cdn.signAssetUrl's options, whose transform is a string or an object.
type signAssetURLCommand struct {
	sdk.SignAssetURLOptions
	transformOption
}

// assetURLCommand holds cdn.getAssetUrl's options, whose transform is a string or an object.
type assetURLCommand struct {
	sdk.CDNAssetURLOptions
	transformOption
}

// pageOutput returns a page, or nil with the error, so a failed call carries no typed nil.
func pageOutput[Page any](result *Page, err error) (any, error) {
	if err != nil {
		return nil, err
	}
	return result, nil
}

func main() {
	scanner := bufio.NewScanner(os.Stdin)
	// Multipart image commands contain up to 20 MiB encoded as base64.
	scanner.Buffer(make([]byte, 4096), 32*1024*1024)
	encoder := json.NewEncoder(os.Stdout)
	var client *sdk.ServerClient
	for scanner.Scan() {
		var cmd command
		err := json.Unmarshal(scanner.Bytes(), &cmd)
		if err == nil && client == nil {
			client, err = sdk.NewServerClient(sdk.Options{APIKey: cmd.APIKey, ProjectID: cmd.ProjectID, BaseURL: cmd.BaseURL, CDNBaseURL: cmd.CDNBaseURL})
		}
		var value any
		if err == nil {
			value, err = invoke(client, cmd)
		}
		output := map[string]any{"ok": true, "value": value}
		if err != nil {
			detail := map[string]any{"message": err.Error(), "kind": "validation"}
			var apiError *sdk.Error
			if errors.As(err, &apiError) {
				detail["code"], detail["status"], detail["details"] = apiError.Code, apiError.Status, apiError.Details
				detail["requestId"] = apiError.RequestID
				detail["traceId"] = apiError.TraceID
				// The shared tests compare the cross-SDK message form; Error() adds code and status.
				message := apiError.Message
				if message == "" {
					message = string(apiError.Code)
				}
				detail["message"] = "[calmlens] " + message
				switch {
				case apiError.Status != 0:
					detail["kind"] = "api"
				case apiError.Code == sdk.CodeSDKTransportError || apiError.Code == sdk.CodeSDKTimeout || apiError.Code == sdk.CodeSDKCancelled:
					detail["kind"] = "transport"
				}
			}
			output = map[string]any{"ok": false, "error": detail}
		}
		if err := encoder.Encode(output); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	}
	if err := scanner.Err(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
