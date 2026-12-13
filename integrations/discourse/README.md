# CalmLens for Discourse

A Discourse plugin that moderates posts, topics and uploaded images with [CalmLens](https://calmlens.com), using your project's moderation policy and Discourse's own review queue. The customer guide is [Discourse](https://calmlens.com/docs/integrations/discourse).

## What it does

- **New topics and replies** are checked before Discourse creates them: the text (with the topic title for a new topic) and each uploaded image. A post the policy holds goes to the review queue as a post needing approval, and its author sees that it is waiting for a moderator.
- **Edits** are checked in the background. When the policy holds an edited post, it is hidden and queued for review, as Discourse does for posts its own automation holds.
- **Later decisions** arrive by webhook: when a CalmLens reviewer allows a held post it is approved or unhidden, and when CalmLens blocks a published post it is hidden and queued.
- **Moderators' decisions** in Discourse's review queue are recorded in CalmLens as reviewer decisions, so the project's history and author strikes agree with the forum.
- Each post is sent with its author's ID (`discourse-user-<id>`), so CalmLens author rules and strikes follow your members, and replies are moderated with the topic's first post and the post they reply to as context.

`allowed` and `limited` posts are shown. `age-restricted`, `blocked` and `purged` posts are held, since Discourse has no age check. Posts CalmLens hasn't decided yet (such as during an outage) are shown, or held when **calmlens hold undecided** is on. Staff posts and personal messages are checked only when their settings are on.

## Development

```bash
bundle install
bundle exec rake check   # Ruby syntax, rubocop-discourse and syntax_tree, as Discourse's plugin CI runs them
bundle exec rake test    # the plugin's logic, against the Ruby SDK's offline mock API
```

The logic in `lib/discourse_calmlens/` (`Outcome`, `Parts`, `ExternalId`, `Moderator`, `Webhook`) runs without Discourse and is tested against `CalmLens::MockServerClient`. `lib/discourse_calmlens/forum.rb`, the jobs and the webhook controller are Discourse's side: `test/fake_discourse.rb` stands in for the Discourse classes behind which new posts are checked and queued. The rest runs only inside Discourse.

## Releases

The plugin is released with the Ruby SDK and takes its version: `scripts/version-sdks.mjs` keeps plugin.rb's `version:` and its `calmlens` gem pin on it. When a release plan includes Ruby, [release-forum-plugins.yml](../../.github/workflows/release-forum-plugins.yml) tags `discourse/v<version>` and attaches `discourse-calmlens-<version>.zip` to that GitHub release. Build the same zip locally with:

```bash
node scripts/build-forum-plugin.mjs discourse dist
```

Discourse installs plugins by cloning a Git repository whose root is the plugin, so the documented install uses a repository that mirrors this directory.
