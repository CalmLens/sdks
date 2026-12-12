---
"@calmlens/sdk": patch
"@calmlens/sdk-php": patch
---

When `getToken` says your page's user has signed out, the comments widget now ends their comment session on the server as well as in the browser, so the next person on the browser can't comment as them. A saved session that ended elsewhere, such as through `endSessions` or account deletion, no longer stops the thread loading: the widget signs the reader out, or in again from your page's token. When your page signs in a different user, the widget reloads the thread, so the previous reader's Edit and Delete controls go. The WordPress plugin gives the widget `getToken` in place of a `token` attribute, so logging out of WordPress signs the reader out of the comments and ends their session.

The widget and the React Native comments view sign in silently when they open (`silent: true` on the sign-in request): a reader whose profile was deleted stays signed out until they press Sign in, rather than getting a new profile from your page's token. `CommentsApi.signInWithToken` takes `{ silent }`.
