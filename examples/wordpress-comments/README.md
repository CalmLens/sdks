# WordPress comments

A local WordPress site that uses the [CalmLens Comments plugin](../../wordpress) in place of
WordPress's own comments. It shows the three things the plugin does:

- **Signed-in WordPress users comment as themselves.** The plugin signs a commenter token for the
  signed-in user on each post page, so they don't make a second account. Visitors who aren't
  signed in can sign in with their email address.
- **Comment counts come from CalmLens.** The post list (Twenty Twenty shows a count with each post)
  asks CalmLens for every post on the page in one request and caches the counts for five minutes.
- **Existing WordPress comments move to CalmLens.** The site starts with six WordPress comments;
  the import sends the five approved ones, replies after their parents, and links registered
  users' comments to the account they sign in with.

Every comment posted through the widget is moderated before anyone else sees it: a comment that
breaks the community guidelines is refused, and its author is told so.

`docker compose up` starts MariaDB and WordPress, then a WP-CLI container installs WordPress,
activates the plugin from `../../wordpress` (mounted, so plugin changes show at once), sets it up
from `.env` and, the first time, seeds three posts, two users and six comments. All content is
made up.

## Run

You need Docker with Compose, and [Bun](https://bun.sh) to build the comments element.

1. In the [CalmLens portal](https://calmlens.com/portal), create a server API key in your project
   with the `sites:read`, `sites:write`, `comments:read` and `comments:write` permissions.
2. From this directory:

   ```sh
   cp .env.example .env   # then set CALMLENS_API_KEY and CALMLENS_PROJECT_ID
   bun run start          # builds the element, then docker compose up
   ```

   The first start finds or creates a site called "WordPress comments example" for
   `http://localhost:6414` in your project. To use a site you created in the portal instead, set
   `CALMLENS_SITE_ID` and add `http://localhost:6414` to its origins.
3. Open http://localhost:6414 and sign in at http://localhost:6414/wp-login.php as `admin`, `ada`
   (an author) or `sam` (a subscriber). Their password is `WORDPRESS_ADMIN_PASSWORD` in `.env`,
   `calmlens-example` unless you change it. The site listens on 127.0.0.1 only.

## Try it

1. Open **Settings → CalmLens Comments** as `admin`, press **Test connection**, then
   **Import comments**. It reports 5 imported: the unapproved comment stays behind, as WordPress
   doesn't show it either. `bun run import` runs the same import with WP-CLI
   (`wp calmlens-comments import`).
2. Open "Volunteers clear two miles of the river path". The imported thread shows, with Morgan's
   comment and its two replies, and you're signed in as yourself.
3. Post a comment and reply to Morgan. Then post a threat, such as "I know where you live and I'm
   going to hurt you": it isn't posted, and the widget says why.
4. Back on the home page, each post shows its CalmLens count. Counts are cached for five minutes;
   an import clears the cached counts of the posts it touched.
5. Sign in as `ada`: her imported reply is hers, so she can edit or delete it.

The widget follows the reader's light or dark setting unless you choose a colour scheme for the
site in the portal.

## How it's put together

- `compose.yaml`: MariaDB, WordPress (PHP 8.4) and the one-off `cli` setup container. The plugin's
  constants come from `.env` through `WORDPRESS_CONFIG_EXTRA`.
- `setup/setup.sh`, `setup/seed.php` and `setup/configure.php`: installs and seeds WordPress, then
  stores the site ID and API key in the plugin's options. The key is an option that is never
  autoloaded or shown again.
- `mu-plugins/calmlens-example.php`: points the plugin at the comments element that
  `bun build-widget.ts` builds from this repository's JavaScript SDK into `widget/`
  (`CALMLENS_COMMENTS_SCRIPT_URL` and `CALMLENS_COMMENTS_STYLE_URL`), and sends the plugin's own
  requests to `CALMLENS_SERVER_API_URL` when you run CalmLens on this computer.

To use a CalmLens API on this computer, set `CALMLENS_API_URL` to the address your browser uses,
such as `http://localhost:6110/v1`, and `CALMLENS_SERVER_API_URL` to the address the containers
reach it at, such as `http://host.docker.internal:6110/v1`. `bun api-relay.ts 6119
http://localhost:6110` forwards `127.0.0.1:6119` to an API that listens only on `localhost`
(set `CALMLENS_SERVER_API_URL=http://host.docker.internal:6119/v1`).

`bun run stop` stops the containers; `bun run reset` also deletes the site and its database, so
the next start installs and seeds it again.
