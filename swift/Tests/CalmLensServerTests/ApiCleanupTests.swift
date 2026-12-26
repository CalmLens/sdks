@testable import CalmLensServer
@testable import CalmLensTesting
import Foundation
import Testing

struct ApiCleanupTests {
  @Test func filteredVersions() async throws {
    let mock = try MockServerClient()
    let previous = try await mock.assets.classify(.content(.text("one")), .init(name: "one.txt", externalId: .value("post")))
    let next = try await mock.assets.createVersion(.content(.text("two")), .init(name: "two.txt", externalId: .value("post")))
    #expect(next.id != previous.id)
    #expect(next.isProcessing)
    let page = try await mock.assets.list(.init(filter: .value(AssetFilter.decision.eq(.allowed))))
    #expect(page.items.map(\.id) == [previous.id])
    #expect(previous.decision == .allowed)
    do {
      _ = try await mock.assets.waitForDelivery(previous.id, resource: .preview, timeout: 0)
      Issue.record("Text has no preview")
    } catch let error as CalmLensError {
      #expect(error.code == CalmLensError.timeout)
    }
  }

  @Test func retrieveHoldRequiresWholeSeconds() throws {
    let options = try AssetsRetrieveOptions(waitDuration: .seconds(12))
    #expect(options.waitTimeout == 12)
    #expect(options.waitFor == .decision)
    #expect(throws: CalmLensError.self) { try AssetsRetrieveOptions(waitDuration: .milliseconds(1500)) }
  }

  @Test func projectSettingsMergePatchNormalizationAndValidation() async throws {
    let mock = try MockServerClient()
    let folder = try await mock.folders.create(.init(name: "Uploads"))

    let initial = try await mock.projects.retrieveSettings()
    #expect(initial.revision == 1)
    #expect(initial.avatarUploaderId == nil)
    #expect(initial.attachmentUploaderId == nil)
    #expect(initial.settings.origins == [])
    #expect(initial.settings.defaultFolderId == nil)
    #expect(initial.settings.humanCheck == .invisible)
    #expect(initial.settings.nativeApps == false)

    let updated = try await mock.projects.updateSettings(
      .init(
        revision: 1,
        settings: .init(
          origins: .value([" HTTPS://App.Example.com "]),
          defaultFolderId: .value(folder.id),
          humanCheck: .value(.always),
          nativeApps: .value(true),
          discussions: .value(.init(closeAfterDays: .value(14))),
          theme: .value(.init(
            colorScheme: .value(.dark),
            light: .value(.init(primary: .value("#112233"), surface: .value("#ffffff"))),
            radius: .value(8),
            fontFamily: .value("Inter")
          ))
        )))
    #expect(updated.revision == 2)
    #expect(updated.settings.origins == ["https://app.example.com"])
    #expect(updated.settings.defaultFolderId == folder.id)
    #expect(updated.settings.humanCheck == .always)
    #expect(updated.settings.nativeApps == true)
    #expect(updated.settings.discussions.closeAfterDays == 14)
    #expect(updated.settings.theme.light.primary == "#112233")
    #expect(updated.settings.theme.radius == 8)
    #expect(updated.settings.theme.fontFamily == "Inter")

    // RFC 7396 merge patch clears nullable nested fields back to null.
    let cleared = try await mock.projects.updateSettings(
      .init(
        revision: 2,
        settings: .init(
          defaultFolderId: .null,
          discussions: .value(.init(closeAfterDays: .null)),
          theme: .value(.init(
            light: .value(.init(primary: .null)),
            radius: .null,
            fontFamily: .null
          ))
        )))
    #expect(cleared.revision == 3)
    #expect(cleared.settings.defaultFolderId == nil)
    #expect(cleared.settings.discussions.closeAfterDays == nil)
    #expect(cleared.settings.theme.light.primary == nil)
    #expect(cleared.settings.theme.light.surface == "#ffffff")
    #expect(cleared.settings.theme.radius == nil)
    #expect(cleared.settings.theme.fontFamily == nil)

    // Revision conflict and invalid folder/origin checks.
    do {
      _ = try await mock.projects.replaceSettings(.init(revision: 1, settings: .init()))
      Issue.record("Expected revision conflict")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.projectSettingsRevisionConflict)
    }

    do {
      _ = try await mock.projects.updateSettings(.init(settings: .init(defaultFolderId: .value("fldr_00000000000000000000"))))
      Issue.record("Expected folder/not-found")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.folderNotFound)
    }

    do {
      _ = try await mock.projects.updateSettings(.init(settings: .init(origins: .value(["https://example.com/path"]))))
      Issue.record("Expected invalid origin format")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.validationInvalidRequest)
    }
  }

  @Test func uploadersAndMetadataFieldsCrudAndDefaults() async throws {
    let mock = try MockServerClient()

    let createdUploader = try await mock.uploaders.create(.init(key: "media", name: "Media"))
    #expect(mock.requests.last?.status == 201)
    #expect(createdUploader.revision == 1)

    do {
      _ = try await mock.uploaders.create(.init(key: "media", name: "Duplicate"))
      Issue.record("Expected uploader/key-taken")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.uploaderKeyTaken)
    }

    let retrievedUploader = try await mock.uploaders.retrieve(createdUploader.id)
    #expect(retrievedUploader.id == createdUploader.id)

    let updatedUploader = try await mock.uploaders.update(createdUploader.id, .init(revision: 1, name: "Media v2"))
    #expect(updatedUploader.revision == 2)
    #expect(updatedUploader.name == "Media v2")

    do {
      _ = try await mock.uploaders.update(createdUploader.id, .init(revision: 1, name: "Stale"))
      Issue.record("Expected uploader/revision-conflict")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.uploaderRevisionConflict)
    }

    let createdField = try await mock.metadataFields.create(.init(id: "dueDate", title: "Due Date", type: .date))
    #expect(mock.requests.last?.status == 201)
    #expect(createdField.icon == .tag)
    #expect(createdField.color == "#64748b")

    do {
      _ = try await mock.metadataFields.create(.init(id: "dueDate", title: "Dup", type: .date))
      Issue.record("Expected metadata-field/already-exists")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.metadataFieldAlreadyExists)
    }

    let ensured = try await mock.metadataFields.ensure(
      .init(fields: [.init(id: "sourceUrl", title: "Source URL", type: .url)]))
    let sourceField = try #require(ensured.fields.first { $0.id == "sourceUrl" })
    #expect(sourceField.icon == .tag)
    #expect(sourceField.color == "#64748b")
  }

  @Test(arguments: [
    ("application/json", 4), ("Application/JSON; charset=utf-8", 4), ("application/ld+json", 4), ("application/msword", 6),
    ("image/png", 100),
  ])
  func anUploadIsHeldToItsTypesSizeLimit(type: String, limit: Int) async throws {
    let mock = try MockServerClient()
    let uploader = try await mock.uploaders.create(
      .init(
        key: "documents", name: "Documents", maxSizeInBytes: .value(100),
        byType: .value(["plaintext-document": .init(maxSizeInBytes: 4), "multimedia-document": .init(maxSizeInBytes: 6)])))
    func upload(_ size: Int) async throws {
      _ = try await mock.assets.create(
        .content(.bytes(Data(count: size), type: type)), .init(name: "file", uploaderId: .value(uploader.id)))
    }

    try await upload(limit)
    do {
      try await upload(limit + 1)
      Issue.record("Expected upload/too-large")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.uploadTooLarge)
    }
  }

  /// The shared scenario covers finding and making a folder by its path; this is what refuses one,
  /// and each upload that takes one.
  @Test func anUploadNamesItsFolderByPath() async throws {
    let mock = try MockServerClient()
    func refusal(_ options: AssetsCreateOptions) async throws -> CalmLensError? {
      do {
        _ = try await mock.assets.create(.content(.text("hello")), options)
        return nil
      } catch let error as CalmLensError { return error }
    }
    let tooDeep = Array(repeating: "a", count: 11).joined(separator: "/")
    for path in ["", "/a", "a/", "a/../b", tooDeep, String(repeating: "a", count: 101)] {
      let error = try await refusal(.init(name: "x", folder: .value(.init(path: path, createIfMissing: true))))
      #expect(error?.code == ErrorCodes.validationInvalidRequest, "\(path)")
    }
    #expect(try await mock.folders.list().items.isEmpty)

    let text = try await mock.text.classify("hello", .init(folder: .value(.init(path: " posts / 1 ", createIfMissing: true))))
    #expect(text.folderId != nil)
    let there = AssetsCreateOptions.Folder(path: "posts/1")
    let part = try await mock.assets.create(
      .part(.bytes(Data([1]), type: "image/png"), isFinal: true), .init(name: "a.png", folder: .value(there)))
    #expect(part.folderId == text.folderId)
    let bundle = try await mock.assets.createBundle(
      .init(name: "Post", folder: .value(there)), subAssets: [.init(.content(.text("hello")), .init(name: "a"))])
    #expect(bundle.folderId == text.folderId)

    let new = AssetsCreateOptions.Folder(path: "new", createIfMissing: true)
    let open = try await mock.assets.create(.init(type: .bundle, name: "Open"))
    let inBundle = try await refusal(.init(name: "x", folder: .value(new), parentId: .value(open.id)))
    #expect(inBundle?.code == ErrorCodes.bundleSubAssetFieldNotAllowed)
    #expect(inBundle?.details["field"]?.string == "folder")
    let folderId = try #require(text.folderId)
    let uploader = try await mock.uploaders.create(.init(key: "posts", name: "Posts", folderId: .value(folderId)))
    let throughUploader = try await refusal(.init(name: "x", folder: .value(new), uploaderId: .value(uploader.id)))
    #expect(throughUploader?.code == ErrorCodes.uploaderFieldNotAllowed)
    #expect(throughUploader?.details["field"]?.string == "folder")
    #expect(try await mock.folders.list().items.map(\.name) == ["posts"])
  }

  /// The shared scenarios cover returning the asset an external ID has and moving by path; this is
  /// what refuses them.
  @Test func returnExistingAndMovesByPathAreRefusedAsTheAPIRefusesThem() async throws {
    let mock = try MockServerClient()
    func refusal(_ send: () async throws -> Asset) async throws -> CalmLensError? {
      do {
        _ = try await send()
        return nil
      } catch let error as CalmLensError { return error }
    }
    let existing = AssetsCreateOptions(name: "a", externalId: .value("photo-1"), returnExisting: .value(true))
    let asset = try await mock.assets.create(.content(.text("hello")), existing)

    let part = try await refusal { try await mock.assets.create(.part(.bytes(Data([1]), type: "image/png"), isFinal: true), existing) }
    var bundleOptions = existing
    bundleOptions.type = .bundle
    let bundle = try await refusal { try await mock.assets.create(bundleOptions) }
    for error in [part, bundle] {
      #expect(error?.code == ErrorCodes.validationInvalidRequest)
      #expect(error?.details["field"]?.string == "returnExisting")
    }
    let open = try await mock.assets.create(.init(type: .bundle, name: "Open"))
    let inBundle = try await refusal {
      try await mock.assets.create(.content(.text("hello")), .init(name: "x", returnExisting: .value(true), parentId: .value(open.id)))
    }
    #expect(inBundle?.code == ErrorCodes.bundleSubAssetFieldNotAllowed)
    #expect(inBundle?.details["field"]?.string == "returnExisting")
    #expect(try await mock.assets.create(.url("https://example.com/b.png"), existing).id == asset.id)
    let text = try await mock.text.classify("hello", .init(externalId: .value("photo-1"), returnExisting: .value(true)))
    #expect(text.id == asset.id)
    #expect(try await mock.assets.list().items.count == 2)

    let made = AssetsCreateOptions.Folder(path: "posts/1", createIfMissing: true)
    let moved = try await mock.assets.move(asset.id, .init(folder: .value(made)))
    let folderId = try #require(moved.folderId)
    for body: JSONValue in [[:], ["folderId": .string(folderId), "folder": ["path": "posts/1"]]] {
      let error = await #expect(throws: CalmLensError.self) {
        _ = try await mock.client.request("POST", "/assets/\(asset.id)/move", body: body)
      }
      #expect(error?.code == ErrorCodes.validationInvalidRequest)
      #expect(error?.details["field"]?.string == "folderId")
    }
    // The client sends only the path when both are set.
    _ = try await mock.assets.move(asset.id, .init(folderId: .value(folderId), folder: .value(made)))
    #expect(mock.requests.last?.json == ["folder": ["path": "posts/1", "createIfMissing": true]])
    #expect(try await mock.assets.move(asset.id, .init(folderId: .null)).folderId == nil)
  }

  @Test func assetInfoFromAnOlderResponseIsNotPending() async throws {
    let mock = try MockServerClient()
    mock.enqueue(body: ["id": "asset-1", "projectId": "project-1", "type": "image", "content": [:], "availability": "available"])
    let info = try await mock.cdn.getAssetInfo("https://cdn.calmlens.com/v1/assets/project-1/asset-1")
    #expect(!info.moderationPending)
  }

  @Test func anUploaderTakesAndLimitsFileTypesOfEveryKind() async throws {
    let mock = try MockServerClient()
    let uploader = try await mock.uploaders.create(
      .init(
        key: "files", name: "Files", allowedContentTypes: .value(["image", ".pdf"]),
        byType: .value(["multimedia-document": .init(maxSizeInBytes: 9), ".pdf": .init(maxSizeInBytes: 4)])))
    func refusal(_ type: String, _ size: Int) async throws -> String? {
      do {
        _ = try await mock.assets.create(
          .content(.bytes(Data(count: size), type: type)), .init(name: "file", uploaderId: .value(uploader.id)))
        return nil
      } catch let error as CalmLensError {
        return error.code
      }
    }

    #expect(try await refusal("image/png", 20) == nil)
    #expect(try await refusal("application/pdf", 4) == nil)
    #expect(try await refusal("application/pdf", 5) == ErrorCodes.uploadTooLarge)
    let docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    #expect(try await refusal(docx, 1) == ErrorCodes.uploadUnsupportedType)
  }

  @Test func listsAndSearchesTakeFileTypes() async throws {
    let mock = try MockServerClient()
    for type in ["image/png", "application/pdf", "text/plain"] {
      _ = try await mock.assets.create(.content(.bytes(Data([1]), type: type)), .init(name: "file"))
    }
    let listed = try await mock.assets.list(.init(accept: "image, .pdf")).items.map(\.content.format)
    #expect(Set(listed) == ["image/png", "application/pdf"])
    let found = try await mock.assets.search(.init(query: "file", accept: ".pdf")).items.map(\.asset.content.format)
    #expect(found == ["application/pdf"])
    await #expect(throws: CalmLensError.self) { try await mock.assets.list(.init(accept: "images")) }
  }

  @Test func clientTokensTakeFileTypes() throws {
    let mock = try MockServerClient()
    for accept in ["image, video/mp4,.pdf", "IMAGE/*,.PDF"] { _ = try mock.clientTokens.sign(read: .init(accept: accept)) }
    let tooMany = (0...20).map { "image/x-\($0)" }.joined(separator: ",")
    for accept in ["", "images", "image,.zip", "*/*", tooMany, "image/" + String(repeating: "x", count: 500)] {
      #expect(throws: CalmLensError.self, "\(accept)") { try mock.clientTokens.sign(read: .init(accept: accept)) }
    }
  }

  @Test func metadataTypesAltTextNullPreservationAndBatchVisibility() async throws {
    let mock = try MockServerClient()
    _ = try await mock.metadataFields.ensure(
      .init(fields: [
        .init(id: "label", title: "Label", type: .string),
        .init(id: "count", title: "Count", type: .number),
        .init(id: "featured", title: "Featured", type: .boolean),
        .init(id: "publishedAt", title: "Published At", type: .date),
        .init(id: "sourceUrl", title: "Source URL", type: .url),
      ]))

    let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    let created = try await mock.assets.create(
      .content(.bytes(png, type: "image/png")),
      .init(
        name: "photo.png",
        metadata: .value([
          "label": "hero",
          "count": 3,
          "featured": true,
          "publishedAt": "2026-01-15T12:00:00Z",
          "sourceUrl": "https://example.com/item",
          "removedOnCreate": .null,
        ]),
        altText: "A red kite"))
    #expect(created.altText == "A red kite")
    #expect(created.metadata == [
      "label": "hero",
      "count": 3,
      "featured": true,
      "publishedAt": "2026-01-15T12:00:00Z",
      "sourceUrl": "https://example.com/item",
    ])

    let classified = try await mock.assets.classify(
      .content(.bytes(png, type: "image/png")),
      .init(name: "classified.png", metadata: .value(["label": "cover"]), altText: "Cover image"))
    #expect(classified.altText == "Cover image")
    #expect(classified.metadata == ["label": "cover"])

    // Null values are preserved in PATCH update request body and omitted from stored metadata.
    let updated = try await mock.assets.update(
      created.id,
      .init(metadata: .value(["label": "updated", "count": .null])))
    #expect(mock.requests.last?.json?["metadata"] == ["label": "updated", "count": .null])
    #expect(updated.metadata == ["label": "updated"])

    // Batch update-metadata preserves null to delete specific keys, and set-visibility updates visibility.
    _ = try await mock.assets.batch(
      .init(assetIds: [created.id], operation: .updateMetadata, metadata: ["label": .null, "featured": false]))
    #expect(mock.requests.last?.json?["metadata"] == ["label": .null, "featured": false])

    _ = try await mock.assets.batch(
      .init(assetIds: [created.id], operation: .setVisibility, visibility: .public))

    let afterBatch = try await mock.assets.retrieve(created.id)
    #expect(afterBatch.metadata == ["featured": false])
    #expect(afterBatch.visibility == .public)

    // Declared field types are enforced across create, classify, update, and batch.
    for (badMeta, label) in [
      (["label": .number(1)], "string"),
      (["count": .string("three")], "number"),
      (["featured": .string("yes")], "boolean"),
      (["publishedAt": .string("2026-02-30")], "date"),
      (["sourceUrl": .string("ftp://example.com")], "url"),
    ] as [([String: JSONValue], String)] {
      do {
        _ = try await mock.assets.create(
          .content(.text("hello")),
          .init(name: "bad-\(label).txt", metadata: .value(.object(badMeta))))
        Issue.record("Expected validation error on create for \(label)")
      } catch let error as CalmLensError {
        #expect(error.code == ErrorCodes.validationInvalidRequest, "\(label)")
      }

      do {
        _ = try await mock.assets.update(created.id, .init(metadata: .value(.object(badMeta))))
        Issue.record("Expected validation error on update for \(label)")
      } catch let error as CalmLensError {
        #expect(error.code == ErrorCodes.validationInvalidRequest, "\(label)")
      }

      do {
        _ = try await mock.assets.batch(.init(assetIds: [created.id], operation: .updateMetadata, metadata: .object(badMeta)))
        Issue.record("Expected validation error on batch for \(label)")
      } catch let error as CalmLensError {
        #expect(error.code == ErrorCodes.validationInvalidRequest, "\(label)")
      }
    }
  }

  @Test func legacyMetadataItemArraysAndValidationShapes() async throws {
    let mock = try MockServerClient()
    _ = try await mock.metadataFields.ensure(
      .init(fields: [
        .init(id: "label", title: "Label", type: .string),
        .init(id: "count", title: "Count", type: .number),
      ]))

    let created = try await mock.assets.create(
      .content(.text("hello")),
      .init(
        name: "legacy.txt",
        metadata: .value(.array([
          ["id": "label", "value": "First"],
          ["id": "label", "value": "Legacy"],
          ["id": "count", "value": 7],
          ["id": "ignored", "value": .null],
        ]))))
    #expect(created.metadata == ["label": "Legacy", "count": 7])

    let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    let rawCreated = try await mock.assets.create(
      .content(.bytes(png, type: "image/png")),
      .init(
        name: "legacy-raw.png",
        metadata: .value(.array([["id": "label", "value": "Raw"], ["id": "ignored", "value": .null]]))))
    #expect(rawCreated.metadata == ["label": "Raw"])

    let updated = try await mock.assets.update(
      created.id,
      .init(metadata: .value(.array([
        ["id": "label", "value": "Updated"],
        ["id": "count", "value": .null],
      ]))))
    #expect(updated.metadata == ["label": "Updated"])

    _ = try await mock.assets.batch(
      .init(
        assetIds: [created.id],
        operation: .updateMetadata,
        metadata: .array([
          ["id": "label", "value": .null],
          ["id": "count", "value": 12],
        ])))
    let refreshed = try await mock.assets.retrieve(created.id)
    #expect(refreshed.metadata == ["count": 12])

    // Declared field type enforcement applies to normalized legacy arrays.
    do {
      _ = try await mock.assets.create(
        .content(.text("hi")),
        .init(name: "bad-legacy.txt", metadata: .value(.array([["id": "count", "value": "not-a-number"]]))))
      Issue.record("Expected validation error for legacy field type")
    } catch let error as CalmLensError {
      let issue = error.details["issues"]?.array?.first
      #expect(issue?["path"] == "metadata.count")
      #expect(issue?["code"] == "validation/invalid-type")
    }

    let tooManyArray = JSONValue.array((0...100).map { .object(["id": .string("k\($0)"), "value": .number(Double($0))]) })
    let tooManyObject = JSONValue.object(Dictionary(uniqueKeysWithValues: (0...100).map { ("k\($0)", .number(Double($0))) }))
    let bigText = JSONValue.string(String(repeating: "x", count: 16_500))
    let invalidShapes: [(JSONValue, String, String)] = [
      ("x", "metadata", "validation/invalid-value"),
      (.number(5), "metadata", "validation/invalid-value"),
      (.bool(true), "metadata", "validation/invalid-value"),
      (.array(["x"]), "metadata.0", "validation/invalid-type"),
      (.array([["value": 1]]), "metadata.0.id", "validation/invalid-type"),
      (.array([["id": 1, "value": 1]]), "metadata.0.id", "validation/invalid-type"),
      (.array([["id": "", "value": 1]]), "metadata.0.id", "validation/invalid-value"),
      (.array([["id": .string(String(repeating: "a", count: 256)), "value": 1]]), "metadata.0.id", "validation/invalid-value"),
      (.array([["id": "ok"]]), "metadata.0.value", "validation/invalid-value"),
      (tooManyArray, "metadata", "validation/too-big"),
      (tooManyObject, "metadata", "validation/too-big"),
      (.array([["id": "big", "value": bigText]]), "metadata", "validation/too-big"),
      (.object(["big": bigText]), "metadata", "validation/too-big"),
    ]
    for (badShape, expectedPath, expectedCode) in invalidShapes {
      do {
        _ = try await mock.assets.create(.content(.text("hi")), .init(name: "bad.txt", metadata: .value(badShape)))
        Issue.record("Expected validation error for \(expectedPath) \(expectedCode)")
      } catch let error as CalmLensError {
        let issue = error.details["issues"]?.array?.first
        #expect(issue?["path"]?.string == expectedPath)
        #expect(issue?["code"]?.string == expectedCode)
      }
    }

    for (batchMeta, expectedCode) in [(.null, "validation/invalid-value"), (.array([]), "validation/too-small"), (.object([:]), "validation/too-small")] as [(JSONValue, String)] {
      do {
        _ = try await mock.assets.batch(.init(assetIds: [created.id], operation: .updateMetadata, metadata: batchMeta))
        Issue.record("Expected batch validation error for \(expectedCode)")
      } catch let error as CalmLensError {
        let issue = error.details["issues"]?.array?.first
        #expect(issue?["path"] == "metadata")
        #expect(issue?["code"]?.string == expectedCode)
      }
    }
  }

  @Test func timelineRouteEventsDefaultSinceAuthorSignalsLimitSearchCursorAndWebhooksPayload() async throws {
    let mock = try MockServerClient()
    let asset1 = try await mock.assets.classify(.content(.text("alpha search term")), .init(name: "alpha-doc.txt", authorId: "author-1"))
    let asset2 = try await mock.assets.classify(.content(.text("alpha search term")), .init(name: "alpha-image.txt", authorId: "author-1"))
    #expect(asset1.id != asset2.id)

    // assets.listTimeline uses /v1/assets/:id/timeline (not /projects/:id/assets/:id/timeline).
    var timelineItems: [MediaSegment] = []
    for try await segment in mock.assets.iterateTimeline(asset1.id) { timelineItems.append(segment) }
    #expect(timelineItems.isEmpty)
    #expect(mock.requests.last?.path == "/assets/\(asset1.id)/timeline")

    // events.list defaults to since=0 when both cursor and since are omitted.
    let page = try await mock.events.list()
    #expect(!page.items.isEmpty)

    // authors.listSignals supports pageSize.
    let signals = try await mock.authors.listSignals("author-1", .init(pageSize: 10))
    #expect(signals.items.isEmpty)
    #expect(mock.requests.last?.query["pageSize"] == "10")

    do {
      _ = try await mock.authors.listSignals("author-1", .init(pageSize: 101))
      Issue.record("Expected validation error for pageSize > 100")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.validationInvalidRequest)
    }

    // assets.search supports cursor, nextCursor, and hasMore.
    let firstSearch = try await mock.assets.search(.init(query: "alpha", pageSize: 1))
    #expect(firstSearch.items.count == 1)
    #expect(firstSearch.hasMore == true)
    let cursor = try #require(firstSearch.nextCursor)

    let secondSearch = try await mock.assets.search(.init(query: "alpha", pageSize: 1, cursor: cursor))
    #expect(secondSearch.items.count == 1)
    #expect(secondSearch.hasMore == false)
    #expect(secondSearch.nextCursor == nil)

    do {
      _ = try await mock.assets.search(.init(query: "beta", pageSize: 1, cursor: cursor))
      Issue.record("Expected cursor/invalid for mismatched query")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.cursorInvalid)
    }

    // assets.search filters by decision (including pending).
    let decisionMock = try MockServerClient(moderate: { input in
      if input.asset.name.hasPrefix("pending") { return try MockDecision("pending") }
      return try MockDecision(input.asset.name.hasPrefix("blocked") ? "blocked" : "allowed")
    })
    let allowedAsset = try await decisionMock.assets.classify(
      .content(.text("hello")),
      .init(name: "allowed-item.txt"))
    let blockedAsset = try await decisionMock.assets.classify(
      .content(.text("hello")),
      .init(name: "blocked-item.txt"))
    let pendingAsset = try await decisionMock.assets.create(
      .content(.text("hello")),
      .init(name: "pending-item.txt"))

    let allowedHits = try await decisionMock.assets.search(.init(query: "item", decision: .allowed))
    #expect(allowedHits.items.map { $0.asset.id } == [allowedAsset.id])
    let blockedHits = try await decisionMock.assets.search(.init(query: "item", decision: .blocked))
    #expect(blockedHits.items.map { $0.asset.id } == [blockedAsset.id])
    let pendingHits = try await decisionMock.assets.search(.init(query: "item", decision: .pending))
    #expect(pendingHits.items.map { $0.asset.id } == [pendingAsset.id])

    // Webhooks.createHeaders uses `payload:`.
    let payload = Data(#"{"id":"evt_1"}"#.utf8)
    let headers = try Webhooks.createHeaders(payload: payload, deliveryId: "del_1", secret: "whsec_test", timestamp: 1_760_000_000)
    #expect(headers[Webhooks.deliveryHeader] == "del_1")
    #expect(Webhooks.verifyRequest(payload: payload, headers: headers.mapValues { [$0] }, secret: "whsec_test", now: 1_760_000_000))
  }

  @Test func mockReceiveUploaderUploadAcceptsClientToken() async throws {
    let mock = try MockServerClient()
    let uploader = try await mock.uploaders.create(.init(key: "tok-up", name: "Token Uploader", access: .token))
    let signed = try mock.client.clientTokens.sign(upload: .init(uploaderId: uploader.id, externalId: "ext-1"))
    let uploaded = try mock.receiveUploaderUpload(uploader.id, text: "hello", name: "note.txt", clientToken: signed.token)
    #expect(uploaded.externalId == "ext-1")
    #expect(uploaded.uploaderId == uploader.id)
  }

  @Test func discussionsRevisionEventsAndMalformedAssetIdValidation() async throws {
    let mock = try MockServerClient()

    do {
      _ = try await mock.assets.retrieve("not-a-valid-id")
      Issue.record("Expected validation/invalid-request for malformed assetId")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.validationInvalidRequest)
      #expect(error.status == 400)
    }

    _ = try await mock.discussions.import(.init(posts: [
      .init(
        id: "rev-p-swift",
        thread: .init(key: "rev-thread-swift", title: "Initial"),
        author: .init(id: "rev-u-swift", name: "Dana"),
        body: "Hello",
        createdAt: 1_765_000_000_000
      )
    ]))

    let thread = try #require(try await mock.threads.list(.init(key: "rev-thread-swift")).items.first)
    #expect(thread.revision == 1)
    let post = try #require(try await mock.posts.list(.init(threadId: thread.id)).items.first)
    #expect(post.revision == 1)

    let featured = try await mock.posts.update(post.id, .init(featured: true, revision: 1))
    #expect(featured.featured == true)
    #expect(featured.revision == 2)

    let unfeatured = try await mock.posts.update(post.id, .init(featured: false, revision: 2))
    #expect(unfeatured.featured == false)
    #expect(unfeatured.revision == 3)

    let featuredEvents = try await mock.events.list(.init(types: [.postFeatured])).items
    let unfeaturedEvents = try await mock.events.list(.init(types: [.postUnfeatured])).items
    #expect(featuredEvents.count == 1)
    #expect(featuredEvents.first?.type == .postFeatured)
    #expect(unfeaturedEvents.count == 1)
    #expect(unfeaturedEvents.first?.type == .postUnfeatured)
  }

  @Test func projectUsageReturnsMonthlyAndYearlyTotals() async throws {
    // 2026-10-15T12:00:00Z
    let nowMs = 1_792_065_600_000
    let mock = try MockServerClient(now: { nowMs })
    _ = try await mock.text.classify("hi", .init(name: "note.txt"))

    let month = try await mock.projects.retrieveUsage()
    #expect(month.period.kind == .month)
    #expect(month.period.start == 1_790_812_800_000)
    #expect(month.period.end == 1_793_491_199_999)
    #expect(month.updatedAt == Double(nowMs))
    let textMeter = try #require(month.meters.first { $0.meter == .textClassificationTokens })
    #expect(textMeter.quantity == 1)
    #expect(textMeter.daily.count == 1)
    #expect(textMeter.daily.first?.date == "2026-10-15")
    #expect(textMeter.daily.first?.quantity == 1)

    let year = try await mock.projects.retrieveUsage(.init(period: .year))
    #expect(year.period.kind == .year)
    #expect(year.period.start == 1_760_486_400_000)
    #expect(year.period.end == Double(nowMs))
  }

  @Test func bundleAggregatesChildDecisionsAndRegions() async throws {
    let moderate: MockModerate = { input in
      if input.asset.name == "bad.png" {
        return try MockDecision("blocked").flag("sexual", 0.91).region("DE", "purged", rule: "de-netzwerk")
      }
      return try MockDecision("allowed").region("DE", "limited", rule: "de-soft")
    }

    let mock = try MockServerClient(moderate: moderate)
    let bundle = try await mock.assets.create(.init(type: .bundle, name: "post"))
    _ = try await mock.assets.create(.content(.bytes(Data("ok".utf8), type: "image/png")), .init(name: "ok.png", parentId: .value(bundle.id)))
    _ = try await mock.assets.create(.content(.bytes(Data("bad".utf8), type: "image/png")), .init(name: "bad.png", parentId: .value(bundle.id)))
    _ = try await mock.assets.completeBundle(bundle.id)

    let settled = try mock.completeProcessing(bundle.id)
    #expect(settled.classification.moderation.decision == .blocked)
    #expect(settled.classification.moderation.flaggedCategories == [.sexual])
    #expect(settled.classification.moderation.regions.count == 1)
    #expect(settled.classification.moderation.regions.first?.region.rawValue == "DE")
    #expect(settled.classification.moderation.regions.first?.status == .purged)

    let autoMock = try MockServerClient(moderate: moderate, completeProcessing: true)
    let autoBundle = try await autoMock.assets.create(.init(type: .bundle, name: "post"))
    _ = try await autoMock.assets.create(.content(.bytes(Data("ok".utf8), type: "image/png")), .init(name: "ok.png", parentId: .value(autoBundle.id)))
    _ = try await autoMock.assets.create(.content(.bytes(Data("bad".utf8), type: "image/png")), .init(name: "bad.png", parentId: .value(autoBundle.id)))
    let done = try await autoMock.assets.completeBundle(autoBundle.id)
    #expect(done.classification.moderation.decision == .blocked)
    #expect(done.classification.moderation.flaggedCategories == [.sexual])

    let reviewMock = try MockServerClient(moderate: { input in
      switch input.asset.name {
      case "sampled.png":
        return try MockDecision("allowed").pendingReview("sampled")
      case "uncertain-profanity.png":
        return try MockDecision("limited").pendingReview("uncertain", uncertainCategories: ["profanity"])
      case "uncertain-violence.png":
        return try MockDecision("limited").pendingReview("uncertain", uncertainCategories: ["violence"])
      default:
        return try MockDecision("allowed")
      }
    })
    let sampledBundle = try await reviewMock.assets.create(.init(type: .bundle, name: "sampled"))
    _ = try await reviewMock.assets.create(.content(.bytes(Data("s".utf8), type: "image/png")), .init(name: "sampled.png", parentId: .value(sampledBundle.id)))
    _ = try await reviewMock.assets.create(.content(.bytes(Data("c".utf8), type: "image/png")), .init(name: "clean.png", parentId: .value(sampledBundle.id)))
    _ = try await reviewMock.assets.completeBundle(sampledBundle.id)
    let sampledDone = try reviewMock.completeProcessing(sampledBundle.id)
    #expect(sampledDone.classification.moderation.pendingReview?.reason == .sampled)
    #expect(sampledDone.classification.moderation.pendingReview?.uncertainCategories == [])

    let uncertainBundle = try await reviewMock.assets.create(.init(type: .bundle, name: "uncertain"))
    _ = try await reviewMock.assets.create(.content(.bytes(Data("s".utf8), type: "image/png")), .init(name: "sampled.png", parentId: .value(uncertainBundle.id)))
    _ = try await reviewMock.assets.create(
      .content(.bytes(Data("p".utf8), type: "image/png")), .init(name: "uncertain-profanity.png", parentId: .value(uncertainBundle.id)))
    _ = try await reviewMock.assets.create(
      .content(.bytes(Data("v".utf8), type: "image/png")), .init(name: "uncertain-violence.png", parentId: .value(uncertainBundle.id)))
    _ = try await reviewMock.assets.completeBundle(uncertainBundle.id)
    let uncertainDone = try reviewMock.completeProcessing(uncertainBundle.id)
    #expect(uncertainDone.classification.moderation.decision == .limited)
    #expect(uncertainDone.classification.moderation.pendingReview?.reason == .uncertain)
    #expect(uncertainDone.classification.moderation.pendingReview?.uncertainCategories == [.violence, .profanity])
  }

  @Test func cdnNormalizesLeadingAtInLens() async throws {
    let mock = try MockServerClient(now: { 1_700_000_000_000 })
    let bare = try mock.cdn.getAssetUrl(.init(assetId: "ast_1", lens: "thumb"))
    let atUrl = try mock.cdn.getAssetUrl(.init(assetId: "ast_1", lens: "@thumb"))
    #expect(bare == atUrl)
    #expect(bare.hasSuffix("/rendered/@thumb"))

    let bareSigned = try mock.cdn.signAssetUrl(.init(assetId: "ast_1", lens: "thumb"), expiresIn: 60)
    let atSigned = try mock.cdn.signAssetUrl(.init(assetId: "ast_1", lens: "@thumb"), expiresIn: 60)
    #expect(bareSigned.url == atSigned.url)

    for bad in ["@", ""] {
      do {
        _ = try mock.cdn.getAssetUrl(.init(assetId: "ast_1", lens: bad))
        Issue.record("Expected invalidArgument for lens \(bad)")
      } catch let error as CalmLensError {
        #expect(error.code == "sdk/invalid-argument")
      }
      do {
        _ = try mock.cdn.signAssetUrl(.init(assetId: "ast_1", lens: bad), expiresIn: 60)
        Issue.record("Expected invalidArgument for signAssetUrl lens \(bad)")
      } catch let error as CalmLensError {
        #expect(error.code == "sdk/invalid-argument")
      }
    }
  }

  @Test func privateThreadsKeepTheirMembersAndScopeCursors() async throws {
    let mock = try MockServerClient()
    let chat = try await mock.threads.create(.init(key: "chat", visibility: .private, members: ["ada", "ben"]))
    _ = try await mock.threads.create(.init(key: "chat-2", visibility: .private, members: ["ada"]))
    _ = try await mock.threads.create(.init(key: "article"))
    do {
      _ = try await mock.threads.create(.init(key: "chat"))
      Issue.record("Expected thread/already-exists")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.threadAlreadyExists)
      #expect(error.details["threadId"]?.string == chat.id)
    }

    let privateKeys = try await mock.threads.list(.init(visibility: .private)).items.map(\.key)
    #expect(Set(privateKeys) == ["chat", "chat-2"])
    let first = try await mock.threads.list(.init(pageSize: 1, memberId: "ada"))
    let cursor = try #require(first.nextCursor)
    #expect(try await mock.threads.list(.init(cursor: cursor, pageSize: 1, memberId: "ada")).items.count == 1)
    for other in [ThreadsListOptions(cursor: cursor, memberId: "ben"), ThreadsListOptions(cursor: cursor, visibility: .private)] {
      do {
        _ = try await mock.threads.list(other)
        Issue.record("Expected cursor/invalid")
      } catch let error as CalmLensError {
        #expect(error.code == ErrorCodes.cursorInvalid)
      }
    }

    let updated = try await mock.threads.update(chat.id, .init(members: ["cleo"], revision: 1))
    #expect(updated.members == ["cleo"])
    #expect(updated.revision == 2)
    #expect(try await mock.threads.list(.init(memberId: "ben")).items.isEmpty)

    _ = try await mock.discussions.import(.init(posts: [
      .init(id: "p1", thread: .init(key: "imported"), author: .init(id: "ada", name: "Ada"), body: "one", createdAt: 1_700_000_000_000)
    ]))
    let imported = try #require(try await mock.threads.list(.init(key: "imported")).items.first)
    #expect(imported.visibility == .public)
    #expect(imported.members.isEmpty)
    do {
      // A stale revision too: the thread being public is refused first.
      _ = try await mock.threads.update(imported.id, .init(members: ["ada"], revision: 9))
      Issue.record("Expected thread/not-private")
    } catch let error as CalmLensError {
      #expect(error.code == ErrorCodes.threadNotPrivate)
    }
  }

  @Test func threadsListKeysImportThreadStatusAndEventResourceKinds() async throws {
    let mock = try MockServerClient()
    _ = try await mock.discussions.import(.init(posts: [
      .init(id: "p1", thread: .init(key: "alpha", status: .closed), author: .init(id: "u1", name: "A"), body: "one", createdAt: 1_700_000_000_000),
      .init(id: "p2", thread: .init(key: "beta"), author: .init(id: "u1", name: "A"), body: "two", createdAt: 1_700_000_001_000),
      .init(id: "p3", thread: .init(key: "gamma", status: .open), author: .init(id: "u1", name: "A"), body: "three", createdAt: 1_700_000_002_000),
    ]))
    let page = try await mock.threads.list(.init(keys: ["alpha", "gamma"]))
    let byKey = Dictionary(uniqueKeysWithValues: page.items.map { ($0.key, $0.status) })
    #expect(byKey == ["alpha": .closed, "gamma": .open])
    #expect(mock.requests.last?.query == ["keys": "alpha,gamma"])
    #expect(EventResource.Kind.post.rawValue == "post")
    #expect(EventResource.Kind.thread.rawValue == "thread")
  }
}
