# CalmLens for NodeBB

A NodeBB 4 plugin (`nodebb-plugin-calmlens`) that checks new topics, replies and edits, and the images
uploaded to them, against a CalmLens project's moderation policy. New posts the policy blocks wait in
NodeBB's post queue; edited posts it blocks are deleted until a moderator restores them or the edit
is fixed. Later CalmLens decisions arrive by webhook and post queued posts or restore and delete
published ones; moderators accepting or rejecting queued posts, restoring held posts and purging
them are recorded in CalmLens. The guide is at https://calmlens.com/docs/integrations/nodebb.

`lib/workflow.js` is the moderation flow, independent of NodeBB; `library.js` connects it to
NodeBB's hooks (`plugin.json`) and stores what CalmLens checked of each post in NodeBB's database.

## Development

```sh
npm install
npm run check   # Biome and node --check
npm test        # node --test: the flow against the SDK's mock CalmLens, and the hooks against an in-memory NodeBB
```

## Releases

The plugin is released with the JavaScript SDK and takes its version: `scripts/version-sdks.mjs`
keeps `package.json`'s version and `library.js`'s `VERSION` on it. `release-forum-plugins.yml` tags
`nodebb/v<version>` and attaches `nodebb-plugin-calmlens-<version>.tgz`, which a forum installs
with `npm install`.
