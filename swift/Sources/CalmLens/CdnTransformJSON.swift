extension CdnTransform {
  /// A transform from JSON: a selector string, or structured options.
  public init?(json: JSONValue) {
    if let selector = json.string {
      self = .selector(selector)
    } else if let options = json.object {
      self = .options(options.mapValues(TransformValue.init(json:)))
    } else {
      return nil
    }
  }
}

extension TransformValue {
  /// A transform value from JSON; a list's items are option sets.
  public init(json: JSONValue) {
    switch json {
    case .string(let value): self = .string(value)
    case .number(let value): self = .number(value)
    case .bool(let value): self = .bool(value)
    case .array(let items): self = .list(items.compactMap { $0.object?.mapValues(TransformValue.init(json:)) })
    case .object(let options): self = .options(options.mapValues(TransformValue.init(json:)))
    case .null: self = .string("")
    }
  }
}
