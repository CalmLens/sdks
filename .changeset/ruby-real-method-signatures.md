---
"@calmlens/sdk-ruby": patch
---

- Methods report their real signatures again through `Method#parameters` and `arity`, on the client, its resources, `Webhooks` and `MockServerClient`. A call that doesn't fit a method's signature, such as `ensure_lenses([...])` instead of `ensure_lenses(lenses: [...])` or a missing ID, raises Ruby's own `ArgumentError` before anything is sent; an option the method doesn't take still raises `CalmLens::InvalidArgumentError`.
- `on_request` names `cdn.get_asset_info` requests `cdn.getAssetInfo` and `events.retrieve_asset` requests `events.retrieveAsset`.
