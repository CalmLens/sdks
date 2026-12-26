---
"calmlens": minor
---

`attach(element, widget, options)` shows any widget in place of an element on a page with no framework, and `destroy` puts the element back. `renderWidget(widget, options)` gives the widget's HTML for a server to send, which `attach` takes over without a flash. Import both from `calmlens/ui` with the widgets you use, such as `imageWidget` or `commentsWidget`: a bundle has only those.
