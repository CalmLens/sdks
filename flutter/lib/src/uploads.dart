import 'package:flutter/widgets.dart';

import 'host.dart';
import 'models.dart';
import 'widget.dart';

ViewCallback? _picking(PickFiles? pick) => pick == null
    ? null
    : (request) async => [
        for (final file in await pick(PickRequest.fromJson(request))) file.toJson(),
      ];

/// Uploads files through an uploader, and shows each one's progress and outcome.
///
/// It's as tall as its files, so put it in something that scrolls, such as a
/// [SingleChildScrollView].
class CalmLensUploader extends CalmLensConnectedWidget {
  /// Shows an uploader.
  const CalmLensUploader({
    required this.uploaderId,
    this.projectId,
    super.token,
    super.getToken,
    super.tokenUrl,
    this.multiple = false,
    this.accept,
    super.baseUrl,
    super.cdnBaseUrl,
    super.messages,
    super.theme,
    super.icons,
    this.pick,
    this.onUploaded,
    this.onRejected,
    this.onFailed,
    super.key,
  });

  /// The uploader's ID.
  final String uploaderId;

  /// The project's ID, for its theme and human check.
  final String? projectId;

  /// Whether the person can choose several files.
  final bool multiple;

  /// The MIME types to offer, such as `image/*`; any file by default.
  final List<String>? accept;

  /// Opens your app's picker in place of the system's. The web always uses the browser's.
  final PickFiles? pick;

  /// Called with each upload that wasn't refused.
  final ValueChanged<UploadedFile>? onUploaded;

  /// Called with each upload that was refused.
  final ValueChanged<UploadedFile>? onRejected;

  /// Called with each file that couldn't be uploaded or checked.
  final ValueChanged<UploadFailure>? onFailed;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'uploader',
    tokens: tokens({'projectId': projectId, 'uploaderId': uploaderId}),
    options: compact({
      'projectId': projectId,
      'uploaderId': uploaderId,
      'multiple': multiple,
      'accept': accept,
    }),
    callbacks: {
      'pick': _picking(pick),
      'onUploaded': (file) => onUploaded?.call(UploadedFile.fromJson(file)),
      'onRejected': (file) => onRejected?.call(UploadedFile.fromJson(file)),
      'onFailed': (file) => onFailed?.call(UploadFailure.fromJson(file)),
    },
    fitsContent: true,
  );
}

/// Lets someone choose from a project's assets: its folders, a search, and a grid of files.
///
/// Give it a height, with an [Expanded] or a [SizedBox]: its files scroll within it.
class CalmLensMediaPicker extends CalmLensConnectedWidget {
  /// Shows a media picker.
  const CalmLensMediaPicker({
    required this.projectId,
    required this.onSelect,
    super.token,
    super.getToken,
    super.tokenUrl,
    this.multiple = false,
    this.maxSelected,
    this.accept,
    this.folderId,
    this.uploaderId,
    this.sources = CalmLensFileSource.values,
    this.pick,
    super.baseUrl,
    super.cdnBaseUrl,
    super.messages,
    super.theme,
    super.icons,
    this.onCancel,
    this.onSelectionChange,
    super.key,
  });

  /// The project whose assets are listed.
  final String projectId;

  /// Called with the chosen assets.
  final ValueChanged<List<PickedAsset>> onSelect;

  /// Whether several assets can be chosen.
  final bool multiple;

  /// The most assets that can be chosen with [multiple].
  final int? maxSelected;

  /// The MIME types to list, such as `image/*`; every file by default.
  final List<String>? accept;

  /// The folder shown first.
  final String? folderId;

  /// An uploader of the project, to let the person add new files on iOS and Android.
  final String? uploaderId;

  /// Where the person can add files from, with [uploaderId].
  final List<CalmLensFileSource> sources;

  /// Opens your app's picker for a source in place of the system's, on iOS and Android.
  final PickFiles? pick;

  /// Called when the person cancels. There's no cancel button without it.
  final VoidCallback? onCancel;

  /// Called whenever the chosen assets change.
  final ValueChanged<List<PickedAsset>>? onSelectionChange;

  static List<PickedAsset> _assets(Json payload) => [
    for (final asset in payload['assets']! as List<Object?>) PickedAsset.fromJson(asset! as Json),
  ];

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'media-picker',
    tokens: tokens({'projectId': projectId}),
    options: compact({
      'projectId': projectId,
      'multiple': multiple,
      'maxSelected': maxSelected,
      'accept': accept,
      'folderId': folderId,
      'uploaderId': uploaderId,
      'sources': [for (final source in sources) source.name],
    }),
    callbacks: {
      'pick': _picking(pick),
      'onSelect': (payload) => onSelect(_assets(payload)),
      'onCancel': telling(onCancel),
      'onSelectionChange': (payload) => onSelectionChange?.call(_assets(payload)),
    },
    drags: ViewDrags.all,
  );
}

/// A box to write in and attach files to.
///
/// It grows with what's written, so put it in something that scrolls or at the end of a [Column].
class CalmLensComposer extends CalmLensConnectedWidget {
  /// Shows a composer.
  const CalmLensComposer({
    required this.onSubmit,
    this.defaultValue,
    this.placeholder,
    this.maxLength,
    this.allowEmpty = false,
    this.clearOnSubmit = true,
    this.accept,
    this.multiple = true,
    this.maxFiles = 4,
    this.attachments = true,
    this.projectId,
    this.uploaderId,
    super.token,
    super.getToken,
    super.tokenUrl,
    super.baseUrl,
    super.cdnBaseUrl,
    super.messages,
    super.theme,
    super.icons,
    this.onCancel,
    super.key,
  });

  /// Sends what was written through your server. An error keeps it in the box.
  final Future<void> Function(ComposerSubmission submission) onSubmit;

  /// The text the box starts with.
  final String? defaultValue;

  /// What the empty box says.
  final String? placeholder;

  /// The longest text, in characters.
  final int? maxLength;

  /// Whether it can be sent with nothing in it.
  final bool allowEmpty;

  /// Whether sending empties the box.
  final bool clearOnSubmit;

  /// The MIME types it takes; images and videos by default.
  final List<String>? accept;

  /// Whether it takes more than one file.
  final bool multiple;

  /// The most files it takes.
  final int maxFiles;

  /// Whether it takes files. They upload through [uploaderId] before [onSubmit].
  final bool attachments;

  /// The project's ID.
  final String? projectId;

  /// The uploader the files go through.
  final String? uploaderId;

  /// Called when the person cancels. There's no cancel button without it.
  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'composer',
    tokens: tokens({'projectId': projectId, 'uploaderId': uploaderId}),
    options: compact({
      'defaultValue': defaultValue,
      'placeholder': placeholder,
      'maxLength': maxLength,
      'allowEmpty': allowEmpty,
      'clearOnSubmit': clearOnSubmit,
      'accept': accept,
      'multiple': multiple,
      'maxFiles': maxFiles,
      'attachments': attachments,
      'projectId': projectId,
      'uploaderId': uploaderId,
    }),
    callbacks: {
      'onSubmit': (submission) => onSubmit(ComposerSubmission.fromJson(submission)),
      'onCancel': telling(onCancel),
    },
    fitsContent: true,
  );
}

/// A profile's photos: add, remove and reorder them, with each one checked as it uploads.
///
/// The first is the main photo. It's as tall as its photos, so put it in something that scrolls,
/// such as a [SingleChildScrollView].
class CalmLensPhotoEditor extends CalmLensConnectedWidget {
  /// Shows a photo editor.
  const CalmLensPhotoEditor({
    required this.photos,
    required this.uploaderId,
    this.projectId,
    this.maxPhotos = 6,
    this.label,
    this.disabled = false,
    this.accept,
    super.token,
    super.getToken,
    super.tokenUrl,
    super.baseUrl,
    super.cdnBaseUrl,
    super.messages,
    super.theme,
    super.icons,
    this.pick,
    this.onAdd,
    this.onRemove,
    this.onReorder,
    super.key,
  });

  /// The saved photos, in order.
  final List<EditorPhoto> photos;

  /// The uploader new photos go through.
  final String uploaderId;

  /// The project's ID, for its theme and human check.
  final String? projectId;

  /// How many photos there can be.
  final int maxPhotos;

  /// Names the list of photos for a screen reader.
  final String? label;

  /// Stops changes to the photos.
  final bool disabled;

  /// The MIME types to offer; `image/*` by default.
  final List<String>? accept;

  /// Opens your app's picker in place of the system's. The web always uses the browser's.
  final PickFiles? pick;

  /// Saves an upload that wasn't refused. Pass it in [photos] next.
  ///
  /// Its decision can still be pending.
  final Future<void> Function(UploadedFile upload)? onAdd;

  /// Removes a photo. An error puts it back.
  final Future<void> Function(EditorPhoto photo)? onRemove;

  /// Saves a new order, as the photos' IDs. An error puts the old one back.
  final Future<void> Function(List<String> ids)? onReorder;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'photo-editor',
    tokens: tokens({'projectId': projectId, 'uploaderId': uploaderId}),
    options: compact({
      'photos': [for (final photo in photos) photo.toJson()],
      'uploaderId': uploaderId,
      'projectId': projectId,
      'maxPhotos': maxPhotos,
      'label': label,
      'disabled': disabled,
      'accept': accept,
    }),
    callbacks: {
      'pick': _picking(pick),
      'onAdd': onAdd == null ? null : (upload) => onAdd!(UploadedFile.fromJson(upload)),
      'onRemove': onRemove == null
          ? null
          : (payload) {
              for (final photo in photos) {
                if (photo.id == payload['id']) return onRemove!(photo);
              }
              return null;
            },
      'onReorder': onReorder == null
          ? null
          : (payload) =>
                onReorder!([for (final id in payload['ids']! as List<Object?>) id! as String]),
    },
    fitsContent: true,
    drags: ViewDrags.held,
  );
}
