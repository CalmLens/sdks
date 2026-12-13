# CalmLens for Matrix (Synapse module)

A [Synapse](https://github.com/element-hq/synapse) module that moderates Matrix messages and media with [CalmLens](https://calmlens.com) **before your homeserver accepts them**. A message your policy blocks is refused: the sender's client gets an error and nobody else ever sees it. An image your policy blocks is refused when it's uploaded, before anyone can download it.

It runs inside your homeserver, so it moderates what your users send in any room, including rooms shared with other homeservers. It can't read encrypted rooms: Synapse only sees their ciphertext.

## How it works

The module registers two of Synapse's spam-checker callbacks:

| Callback | Runs | The module |
| --- | --- | --- |
| `check_event_for_spam` | When a user sends a message, before Synapse stores it | Checks the text of `m.text`, `m.notice` and `m.emote` messages, and the new text of edits. A message whose decision is in `remove_decisions`, or whose sender CalmLens has suspended or banned, is refused with `403 M_FORBIDDEN`, `error_message`, and the CalmLens asset ID and decision as `calmlens_asset_id` and `calmlens_decision`. |
| `check_media_file_for_spam` | When Synapse stores an uploaded file | Checks PNG, JPEG, GIF and WebP images up to 20 MB. A refused image is deleted and its download answers 404. |

Each message is sent with:

- `authorId`: the sender's Matrix ID, so CalmLens [author records and rules](https://calmlens.com/docs/guides/authors) count strikes;
- `context`: the room's (or thread's) last `context_messages` accepted messages, kept in memory, so a reply is read in its [conversation](https://calmlens.com/docs/guides/threaded-moderation);
- `externalId`: `matrix:<event ID>`.

Synapse doesn't tell modules who uploaded a file, so media is checked without an author or context, with `externalId` `matrix:media:<server>:<media ID>`.

## Timeouts and failures

The sender waits for the check, and Synapse sets no limit of its own, so the module gives each check `timeout_ms` (3 seconds by default). A check that fails or runs out of time accepts the message (`failure_mode: open`, the default) or refuses it (`closed`). Checks run on Synapse's thread pool, so they don't hold up the rest of the homeserver.

By default only your own users' messages and uploads are checked. With `moderate_federated: true`, events and media from other homeservers are checked too: Synapse doesn't accept a refused event from another server into its view of the room (it's soft-failed), but members of other homeservers may still see it.

## Install

The module needs Synapse 1.140 or later and Python 3.11 or later.

With Docker, build Synapse with the module from this directory and use the image as you use `matrixdotorg/synapse`:

```bash
docker build -t synapse-calmlens .
```

Otherwise install it into Synapse's Python environment: `pip install /path/to/sdks/integrations/matrix`.

Then add it to `homeserver.yaml` and restart Synapse:

```yaml
modules:
  - module: calmlens_synapse.CalmLensModule
    config:
      # Or leave these out and set CALMLENS_API_KEY and CALMLENS_PROJECT_ID for Synapse.
      api_key: "<a CalmLens API key that can upload assets>"
      project_id: "<its project ID>"
```

## Settings

| Key | Default | |
| --- | --- | --- |
| `api_key`, `project_id` | Required | The CalmLens API key and its project, or the `CALMLENS_API_KEY` and `CALMLENS_PROJECT_ID` environment variables. |
| `timeout_ms` | `3000` | How long one check may take, from 100 to 60,000. |
| `failure_mode` | `open` | `open` accepts, `closed` refuses what CalmLens couldn't check in time. |
| `remove_decisions` | `[age-restricted, blocked, purged]` | Decisions that refuse a message or image. A room can't show content only to age-checked members, so age-restricted content is refused too. |
| `context_messages` | `5` | Earlier messages sent as context, 0 to 20. With 0 the module keeps no text in CalmLens. |
| `moderate_media` | `true` | Check uploaded images. |
| `moderate_federated` | `false` | Also check events and media from other homeservers. |
| `exempt_users` | `[]` | Matrix IDs, such as your moderators' or bridges', whose messages aren't checked. |
| `uploader_id` | None | An [uploader](https://calmlens.com/docs/guides/uploaders) whose moderation policy and folder apply. |
| `error_message` | A short explanation | What a refused sender's client is told. |
| `base_url` | CalmLens | The CalmLens API, or the `CALMLENS_BASE_URL` environment variable. |

## Limits

- Encrypted rooms can't be checked.
- Images are checked when they're uploaded, without their author or conversation. Video, audio and files aren't checked, and neither are captions of images.
- Context is kept in memory, per Synapse process, and restarts empty. With [workers](https://element-hq.github.io/synapse/latest/workers.html), each event-creating worker keeps its own.

## Development

```bash
cd integrations/matrix
python -m venv .venv && .venv/bin/pip install -e '.[test]' ../../python mypy
.venv/bin/python -m unittest discover -s tests -v
.venv/bin/python -m mypy
```
