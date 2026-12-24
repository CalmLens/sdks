=== CalmLens Comments ===
Contributors: calmlens
Tags: comments, moderation, spam, community, comment system
Requires at least: 6.5
Tested up to: 7.2
Requires PHP: 8.2
Stable tag: 0.62.1
License: MIT
License URI: https://opensource.org/licenses/MIT

Moderated comment threads from CalmLens in place of WordPress's comments, with your users signed in and your existing comments imported.

== Description ==

CalmLens Comments replaces your theme's comment area with a comment thread hosted and moderated by CalmLens. Every comment is checked against your project's moderation policy before other readers see it.

You choose the policy: start from a built-in one, such as General or Kids, and adjust what it allows. Moderators work in the CalmLens portal.

* **Comment area:** public posts with comments open show the CalmLens comment thread instead of the theme's comments, in classic and block themes alike. Private and draft posts keep WordPress's comments, and a password-protected post shows its thread only once the reader enters the password.
* **Single sign-on:** readers who are signed in to WordPress comment as themselves, without a second account. Readers who aren't signed in can sign in with a code sent to their email address.
* **Comment counts:** your theme's comment counts come from CalmLens, cached for a few minutes. If CalmLens can't be reached, pages show WordPress's own counts.
* **Import:** send the existing comments on your public posts to CalmLens with a button on the settings page or with WP-CLI (`wp calmlens-comments import`). Approved comments are published, held ones arrive removed for a moderator to restore, trashed ones as deleted placeholders that keep their replies in place, and spam is left out. An import that stops carries on from where it stopped. Comments imported before are skipped, or with the update option take their current text and status. Comments longer than 5,000 characters are cut, and the import lists them.
* **WooCommerce reviews:** optionally show moderated CalmLens Reviews on products, with stars and verified buyers, and email customers to ask for one.

Comments posted to WordPress's own comment form are refused while CalmLens shows a post's comments, since that form is no longer on the page.

= What you need =

The plugin is the WordPress side of the [CalmLens](https://calmlens.com) service, so it needs a CalmLens account, a project and an API key. An account is free to create and starts with free uploads, without a card. Each comment posted counts as one upload. After the free allowance, moderation, comment thread loads and storage are billed by CalmLens: see [pricing](https://calmlens.com/docs/pricing). Every feature of the plugin works on the free allowance.

CalmLens shows a "Comments by CalmLens" link under each thread. You can turn it off in your CalmLens project's settings: that is free, but needs a payment method on your CalmLens account.

== Installation ==

1. In the CalmLens portal, create a project for your blog, with your blog's address among its origins, and copy its ID.
2. Create an API key with the `discussions:write` and `settings:read` permissions so it can read project settings, sign commenters in, and import comments. For WordPress privacy tools, add `authors:read` for exports and both `authors:read` and `authors:write` for erasure.
3. Install and activate the plugin, then open **Settings → CalmLens Comments**.
4. Enter the project ID and API key, save, and press **Test connection**.
5. To bring your existing comments across, press **Import comments**, or run `wp calmlens-comments import`.

== Frequently Asked Questions ==

= Where is my API key kept? =

In your WordPress database, as an option that isn't loaded with every page. It is never written into pages. Your server uses it to sign readers in and to import comments.

= How do I change the name or avatar a signed-in user comments with? =

Use the `calmlens_comments_author` filter. It receives the author (`id`, `name`, `avatarUrl`, `email`) and the `WP_User`. Return null to have that user comment as a visitor, or leave out `email` so they get no reply emails. Keep `id` as it is: their imported comments use it. CalmLens copies the avatar, moderates it and serves it from its CDN, so readers' browsers never load it from Gravatar or your site.

`add_filter( 'calmlens_comments_author', function ( $author, $user ) {
	$author['name'] = $user->first_name ?: $author['name'];
	return $author;
}, 10, 2 );`

= Can I keep WordPress's comments on some posts? =

Use the `calmlens_comments_active` filter, which receives whether CalmLens Comments replaces a post's comments and the post.

= Does it replace WooCommerce product reviews? =

Only if you turn on **Show CalmLens Reviews on WooCommerce products** in the settings. Buyers are then marked as verified, and **Import comments** brings your existing reviews with their stars. WooCommerce's ratings follow CalmLens's: when a product's page is viewed, at most every few minutes, and daily for every product.

WooCommerce's own reviews are never changed, and turning the setting or the plugin off brings them and their ratings back. Shops where only verified owners can leave reviews keep WooCommerce's reviews.

= Can it ask customers for reviews? =

Yes, with CalmLens Reviews on products. Turn on **CalmLens review request** under **WooCommerce → Settings → Emails** and choose how many days after an order is completed to send it. Its links let customers review without an account, marked as verified, and each email has an unsubscribe link. Your shop sends it, like its other emails. WooCommerce's own review request email isn't sent while products show CalmLens Reviews.

= Does logging out of WordPress sign the reader out of the comments? =

Yes. The next page with comments that the browser opens signs them out, so the next person on a shared computer can't comment as them.

= Do pages for signed-in users get cached? =

The page carries a sign-in token for that user, so the plugin defines `DONOTCACHEPAGE` on it, which page caching plugins follow. Other visitors' pages can be cached as usual.

= Can I load the comments script from somewhere else? =

Define `CALMLENS_COMMENTS_SCRIPT_URL` in `wp-config.php`, and `CALMLENS_COMMENTS_STYLE_URL` for its stylesheet (`CALMLENS_COMMENTS_REVIEWS_SCRIPT_URL` and `CALMLENS_COMMENTS_REVIEWS_STYLE_URL` for reviews). `CALMLENS_COMMENTS_API_URL` changes the API's address in the same way, and `CALMLENS_COMMENTS_API_KEY` sets the API key in `wp-config.php` instead of storing it in the database.

= What happens to my comments if I deactivate the plugin? =

WordPress's own comments and comment form come back, with the comments WordPress already had: the import copies them and never changes or deletes them. Comments posted in CalmLens stay in your CalmLens project.

= Can I remove the "Comments by CalmLens" link? =

Yes, with the "Comments by CalmLens link" setting in your CalmLens project. Turning it off is free, but needs a payment method on your CalmLens account; if the payment method is removed, the link returns. Nothing shows until you save a project ID.

= What does the import send? =

Each comment but spam (not pingbacks or trackbacks) on a public post without a password, whose parents aren't spam either, with its status: its text, when it was posted, the post's ID, address and title, and its author's name and email address. Registered users' comments are linked to the same author they sign in as, and a guest's comments to whoever signs in with a code sent to the guest's email address.

== External services ==

This plugin connects to CalmLens (https://calmlens.com), which hosts and moderates the comments.

* Pages with comments load the comments script from CalmLens's CDN (`cdn.calmlens.com`), which then loads the post's comments. The project ID, the post's ID, address and title are in the page.
* For a reader signed in to WordPress, the page carries a token your server signed with their author ID, display name, avatar address and email address, which the comments script sends to CalmLens when they comment. CalmLens fetches the avatar address once to copy and moderate the picture.
* What a reader writes, and the email address they sign in with if they have no WordPress account, goes from their browser to CalmLens.
* Before a reader posts or signs in by email, CalmLens can check they are a person with Cloudflare Turnstile, which loads from `challenges.cloudflare.com` in the reader's browser. Your CalmLens project's settings can turn the check before posting off.
* Comment counts are fetched from `api.calmlens.com` by your server with the post IDs.
* If you show CalmLens Reviews on WooCommerce products, product pages load the reviews script, a signed-in customer's token says whether they bought the product, a customer who opens a review request's link is signed in the same way with their first name, last initial and email address, your server fetches ratings with the product IDs, and the import sends your reviews.
* The connection test and the import send requests to `api.calmlens.com` with your API key; the import sends your comments as described above.
* When you use WordPress's personal data export or erasure tools, your server sends the person's email address to `api.calmlens.com` to find, export or erase their comments.
* Requests from your server name the plugin's version and your site's address.

Nothing is sent until you save a project ID.

CalmLens [Terms of Service](https://calmlens.com/terms) and [Privacy Policy](https://calmlens.com/privacy-policy). Cloudflare [Terms of Use](https://www.cloudflare.com/website-terms/) and [Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/).

== Screenshots ==

1. A post's comments, with replies and the signed-in WordPress user's comment box.
2. The settings page: project, API key, connection test and comment import.
3. Comment counts from CalmLens on the post list.

== Source code ==

The plugin's source, tests and build script are at https://github.com/CalmLens/sdks/tree/main/integrations/wordpress. The comments script that CalmLens's CDN serves is minified; it is built from https://github.com/CalmLens/sdks/tree/main/javascript.

== Changelog ==

The plugin is released with the CalmLens PHP SDK and shares its version. Each release's notes are on its `wordpress/v<version>` release at https://github.com/CalmLens/sdks/releases.
