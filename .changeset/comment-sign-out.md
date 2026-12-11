---
"@calmlens/sdk": minor
---

Signing out of the comments widget now ends the reader's session on the server, so the session can't be used again from anywhere. A reader who signs out or deletes their account stays signed out on later pages, even when your page has a sign-in token, until they press Sign in. With `getToken`, the widget asks your page for a token when it opens: if your page's user has signed out, the widget signs out too, and if another user is signed in, it signs in as them. The comments API client has a new `endSession()` method.
