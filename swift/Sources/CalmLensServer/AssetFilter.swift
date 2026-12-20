import CalmLens
import Foundation

/// Expressions for AssetsListOptions.filter. Use .value(expression) for a filter.
public enum AssetFilter {
  private static func encode<T>(_ value: T) -> String {
    let raw = (value as? Moderation.Decision)?.rawValue ?? String(describing: value)
    return "\"" + raw.replacingOccurrences(of: "\\", with: "\\\\")
      .replacingOccurrences(of: "\"", with: "\\\"") + "\""
  }

  public struct Tags<T>: Sendable {
    fileprivate let name: String
    fileprivate init(_ name: String) { self.name = name }
    public func oneOf(_ first: T, _ more: T...) -> String {
      name + "=in=(" + ([first] + more).map(encode).joined(separator: ",") + ")"
    }
    public func noneOf(_ first: T, _ more: T...) -> String {
      name + "=out=(" + ([first] + more).map(encode).joined(separator: ",") + ")"
    }
  }

  public struct Field<T>: Sendable {
    fileprivate let name: String
    fileprivate init(_ name: String) { self.name = name }
    public func eq(_ value: T) -> String { name + "==" + encode(value) }
    public func ne(_ value: T) -> String { name + "!=" + encode(value) }
    public func lt(_ value: T) -> String { name + "<" + encode(value) }
    public func lte(_ value: T) -> String { name + "<=" + encode(value) }
    public func gt(_ value: T) -> String { name + ">" + encode(value) }
    public func gte(_ value: T) -> String { name + ">=" + encode(value) }
    public func missing() -> String { name + "==null" }
    public func oneOf(_ first: T, _ more: T...) -> String {
      name + "=in=(" + ([first] + more).map(encode).joined(separator: ",") + ")"
    }
    public func noneOf(_ first: T, _ more: T...) -> String {
      name + "=out=(" + ([first] + more).map(encode).joined(separator: ",") + ")"
    }
  }
  public static func and(_ a: String, _ b: String) -> String { "(" + a + ";" + b + ")" }
  public static func or(_ a: String, _ b: String) -> String { "(" + a + "," + b + ")" }
  // BEGIN GENERATED ASSET FIELDS
  public static let id = Field<String>("id")
  public static let parentId = Field<String>("parentId")
  public static let folderId = Field<String>("folderId")
  public static let uploaderId = Field<String>("uploaderId")
  public static let createdAt = Field<Int64>("createdAt")
  public static let updatedAt = Field<Int64>("updatedAt")
  public static let type = Field<String>("type")
  public static let name = Field<String>("name")
  public static let externalId = Field<String>("externalId")
  public static let externalUrl = Field<String>("externalUrl")
  public static let authorId = Field<String>("authorId")
  public static let tags = Tags<String>("tags")
  public static let autoTags = Tags<String>("autoTags")
  public static let altText = Field<String>("altText")
  public static let autoTaggingStatus = Field<String>("autoTaggingStatus")
  public static let visibility = Field<String>("visibility")
  public static let uploadStatus = Field<String>("upload.status")
  public static let uploadUpdatedAt = Field<Int64>("upload.updatedAt")
  public static let classificationStatus = Field<String>("classification.status")
  public static let classificationUpdatedAt = Field<Int64>("classification.updatedAt")
  public static let classificationCompletedAt = Field<Int64>("classification.completedAt")
  public static let decision = Field<Moderation.Decision>("classification.moderation.decision")
  public static let contentStatus = Field<String>("content.status")
  public static let contentRemovalReason = Field<String>("content.removalReason")
  public static let contentUpdatedAt = Field<Int64>("content.updatedAt")
  public static let contentFormat = Field<String>("content.format")
  public static let contentExtension = Field<String>("content.extension")
  public static let contentSizeInBytes = Field<Int64>("content.sizeInBytes")
  public static let trashedAt = Field<Int64>("trashedAt")
  public static let previousAssetId = Field<String>("previousAssetId")
  public static let versionExternalId = Field<String>("versionExternalId")
  // END GENERATED ASSET FIELDS
}
