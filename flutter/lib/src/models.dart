import 'package:flutter/foundation.dart';

/// The JSON a view sent, as a map.
typedef Json = Map<String, Object?>;

/// Leaves out what wasn't given, so the views use their own defaults.
Json compact(Json json) => {for (final MapEntry(:key, :value) in json.entries) key: ?value};

/// An error with a message for the person using the app.
///
/// Throw it from a callback such as `onSend`, and the widget shows [message]. The widgets show their
/// own message for any other error.
class CalmLensException implements Exception {
  /// Creates an error the widget shows as [message].
  const CalmLensException(this.message);

  /// What the widget shows.
  final String message;

  @override
  String toString() => 'CalmLensException: $message';
}

/// Who's looking at an asset: their country, and whether they confirmed their age.
@immutable
class ViewerClaims {
  /// Creates the viewer's claims.
  const ViewerClaims({this.region, this.ageConfirmed = false});

  /// The viewer's country, as a two-letter code such as `GB`.
  final String? region;

  /// Whether the viewer confirmed their age.
  final bool ageConfirmed;

  /// The claims as the views read them.
  Json toJson() => compact({'region': region, 'ageConfirmed': ageConfirmed});
}

/// A comment the reader posted.
@immutable
class PostedComment {
  /// Creates a posted comment.
  const PostedComment({required this.id, required this.status, this.parentId});

  /// Reads a comment a view sent.
  factory PostedComment.fromJson(Json json) => PostedComment(
    id: json['id']! as String,
    status: json['status']! as String,
    parentId: json['parentId'] as String?,
  );

  /// The comment's ID.
  final String id;

  /// `published`, `limited`, `pending` or `removed`.
  final String status;

  /// The comment it replies to, or null.
  final String? parentId;
}

/// A review, or a reply to one, the reader posted.
@immutable
class PostedReview extends PostedComment {
  /// Creates a posted review.
  const PostedReview({
    required super.id,
    required super.status,
    super.parentId,
    this.rating,
    this.title,
    this.verified = false,
  });

  /// Reads a review a view sent.
  factory PostedReview.fromJson(Json json) => PostedReview(
    id: json['id']! as String,
    status: json['status']! as String,
    parentId: json['parentId'] as String?,
    rating: (json['rating'] as num?)?.toInt(),
    title: json['title'] as String?,
    verified: json['verified'] as bool? ?? false,
  );

  /// The stars given, from 1 to 5, or null for a reply.
  final int? rating;

  /// The review's headline.
  final String? title;

  /// Whether your server verified the purchase.
  final bool verified;
}

/// Where someone adds files from.
enum CalmLensFileSource {
  /// The camera.
  camera,

  /// The photo library.
  photos,

  /// Files and cloud drives.
  files,
}

/// What a widget asks your picker for.
@immutable
class PickRequest {
  /// Creates a request for files.
  const PickRequest({required this.source, required this.multiple, required this.accept});

  /// Reads a request a view sent.
  factory PickRequest.fromJson(Json json) => PickRequest(
    source: CalmLensFileSource.values.byName(json['source']! as String),
    multiple: json['multiple']! as bool,
    accept: [for (final type in json['accept']! as List<Object?>) type! as String],
  );

  /// Where the person chose to add files from. The uploader always asks for [CalmLensFileSource.files].
  final CalmLensFileSource source;

  /// Whether the widget takes more than one file.
  final bool multiple;

  /// The MIME types it takes, such as `image/*`; empty for any file.
  final List<String> accept;
}

/// A file your picker returned.
@immutable
class PickedFile {
  /// Creates a picked file from where it is.
  const PickedFile({required this.uri, this.name, this.type});

  /// A `file://` URI, or on Android a `content://` URI.
  final Uri uri;

  /// The file's name, when the picker knows it.
  final String? name;

  /// The file's MIME type, when the picker knows it.
  final String? type;

  /// The file as the views read it.
  Json toJson() => compact({'uri': uri.toString(), 'name': name, 'type': type});
}

/// Opens your app's own picker, and returns the files; none when the person cancels.
typedef PickFiles = Future<List<PickedFile>> Function(PickRequest request);

/// An upload that finished.
@immutable
class UploadedFile {
  /// Creates a finished upload.
  const UploadedFile({
    required this.assetId,
    required this.name,
    required this.contentType,
    this.decision,
    this.unmetFaceRequirement,
  });

  /// Reads an upload a view sent.
  factory UploadedFile.fromJson(Json json) => UploadedFile(
    assetId: json['assetId']! as String,
    name: json['name']! as String,
    contentType: json['contentType']! as String,
    decision: json['decision'] as String?,
    unmetFaceRequirement: json['unmetFaceRequirement'] as String?,
  );

  /// The asset it became.
  final String assetId;

  /// The moderation decision, when the uploader reveals decisions.
  final String? decision;

  /// The file's name.
  final String name;

  /// The file's MIME type.
  final String contentType;

  /// Why a photo doesn't meet the uploader's face rule: `too-few`, `too-many` or `not-evaluated`.
  final String? unmetFaceRequirement;
}

/// A file that couldn't be uploaded or checked.
@immutable
class UploadFailure {
  /// Creates a failed upload.
  const UploadFailure({
    required this.name,
    required this.contentType,
    this.errorCode,
    this.assetId,
  });

  /// Reads a failure a view sent.
  factory UploadFailure.fromJson(Json json) => UploadFailure(
    name: json['name']! as String,
    contentType: json['contentType']! as String,
    errorCode: json['errorCode'] as String?,
    assetId: json['assetId'] as String?,
  );

  /// The file's name.
  final String name;

  /// The file's MIME type.
  final String contentType;

  /// What went wrong, as a CalmLens error code.
  final String? errorCode;

  /// The asset, when the file uploaded but couldn't be checked.
  final String? assetId;
}

/// One of a project's assets, as the media picker returns it.
@immutable
class PickedAsset {
  /// Creates a picked asset.
  const PickedAsset({
    required this.id,
    required this.name,
    required this.mimeType,
    required this.kind,
    required this.size,
    required this.createdAt,
    required this.url,
    this.width,
    this.height,
    this.folderId,
    this.previewUrl,
    this.altText,
  });

  /// Reads an asset a view sent.
  factory PickedAsset.fromJson(Json json) => PickedAsset(
    id: json['id']! as String,
    name: json['name']! as String,
    mimeType: json['mimeType']! as String,
    kind: json['kind']! as String,
    size: (json['size']! as num).toInt(),
    createdAt: DateTime.fromMillisecondsSinceEpoch(
      (json['createdAt']! as num).toInt(),
      isUtc: true,
    ),
    url: json['url']! as String,
    width: (json['width'] as num?)?.toInt(),
    height: (json['height'] as num?)?.toInt(),
    folderId: json['folderId'] as String?,
    previewUrl: json['previewUrl'] as String?,
    altText: json['altText'] as String?,
  );

  /// The asset's ID.
  final String id;

  /// The file's name.
  final String name;

  /// The file's MIME type.
  final String mimeType;

  /// `image`, `video`, `audio`, `document` or `file`.
  final String kind;

  /// Its size in bytes.
  final int size;

  /// When it was uploaded.
  final DateTime createdAt;

  /// Its CDN URL, to show with `CalmLensAsset` or keep.
  final String url;

  /// Its width in pixels, when it has one.
  final int? width;

  /// Its height in pixels, when it has one.
  final int? height;

  /// The folder it is in, or null for the top of the project.
  final String? folderId;

  /// A small preview image, when it has one.
  final String? previewUrl;

  /// Describes the asset.
  final String? altText;
}

/// The name and type of a file someone attached.
@immutable
class AttachedFile {
  /// Creates an attached file.
  const AttachedFile({required this.name, required this.contentType});

  /// The file's name.
  final String name;

  /// The file's MIME type.
  final String contentType;
}

/// What someone wrote and attached.
@immutable
class ComposerSubmission {
  /// Creates a submission.
  const ComposerSubmission({required this.text, this.assetIds = const [], this.files = const []});

  /// Reads a submission a view sent.
  factory ComposerSubmission.fromJson(Json json) => ComposerSubmission(
    text: json['text']! as String,
    assetIds: [for (final id in json['assetIds']! as List<Object?>) id! as String],
    files: [
      for (final file in json['files']! as List<Object?>)
        AttachedFile(
          name: (file! as Json)['name']! as String,
          contentType: (file as Json)['contentType']! as String,
        ),
    ],
  );

  /// What they wrote.
  final String text;

  /// The assets their files became.
  final List<String> assetIds;

  /// The files they attached.
  final List<AttachedFile> files;
}

/// Where a chat message is.
enum ChatItemStatus {
  /// On its way to your server.
  sending,

  /// Waiting for a decision.
  held,

  /// Delivered.
  sent,

  /// Not allowed.
  refused,

  /// Not checked because of a fault.
  failed,
}

/// How a chat shows a message with a moderation decision.
typedef ChatItemState = ({ChatItemStatus status, bool covered});

/// How `CalmLensChat` shows a message with this moderation [decision].
///
/// A limited message is delivered, and covered for whoever receives it. So is an age-restricted one,
/// when the person receiving it has confirmed their age; otherwise it's refused. Anything without a
/// final decision is held, so it's safe to deliver only messages whose status is
/// [ChatItemStatus.sent]. A check that failed has no decision: use [ChatItemStatus.failed] yourself.
ChatItemState chatItemState(String? decision, {bool mine = false, bool ageConfirmed = false}) =>
    switch (decision) {
      'allowed' => (status: ChatItemStatus.sent, covered: false),
      'limited' => (status: ChatItemStatus.sent, covered: !mine),
      'age-restricted' when ageConfirmed => (status: ChatItemStatus.sent, covered: !mine),
      'age-restricted' || 'blocked' || 'purged' => (status: ChatItemStatus.refused, covered: false),
      _ => (status: ChatItemStatus.held, covered: false),
    };

/// What a chat attachment is.
enum ChatAttachmentType {
  /// A picture.
  image,

  /// A video.
  video,

  /// A sound recording.
  audio,

  /// Any other file.
  file,
}

/// A file in a chat message.
@immutable
class ChatAttachment {
  /// Creates an attachment.
  const ChatAttachment({
    required this.type,
    required this.url,
    this.name,
    this.alt,
    this.width,
    this.height,
  });

  /// What it is.
  final ChatAttachmentType type;

  /// Where it is.
  final String url;

  /// The file's name, shown for a [ChatAttachmentType.file].
  final String? name;

  /// Describes an image.
  final String? alt;

  /// Its width in pixels.
  final int? width;

  /// Its height in pixels.
  final int? height;

  /// The attachment as the views read it.
  Json toJson() => compact({
    'type': type.name,
    'url': url,
    'name': name,
    'alt': alt,
    'width': width,
    'height': height,
  });
}

/// An emoji people reacted to a message with.
@immutable
class ChatReaction {
  /// Creates a reaction.
  const ChatReaction({required this.emoji, this.count = 1, this.mine = false});

  /// The emoji.
  final String emoji;

  /// How many people reacted with it. Shown from two.
  final int count;

  /// Whether the reader is one of them.
  final bool mine;

  /// The reaction as the views read it.
  Json toJson() => {'emoji': emoji, 'count': count, 'mine': mine};
}

/// An emoji the reader can react with.
@immutable
class ChatReactionChoice {
  /// Creates a choice.
  const ChatReactionChoice({required this.emoji, required this.label});

  /// The emoji.
  final String emoji;

  /// Its name, for a screen reader.
  final String label;

  /// The choice as the views read it.
  Json toJson() => {'emoji': emoji, 'label': label};
}

/// Who wrote a chat message.
@immutable
class ChatAuthor {
  /// Creates an author.
  const ChatAuthor({required this.name, this.avatarUrl});

  /// Their name.
  final String name;

  /// Their picture.
  final String? avatarUrl;

  /// The author as the views read it.
  Json toJson() => compact({'name': name, 'avatarUrl': avatarUrl});
}

/// A covered message's content.
@immutable
class ChatRevealed {
  /// Creates the content to show.
  const ChatRevealed({this.text, this.attachments = const []});

  /// What it says.
  final String? text;

  /// Its files.
  final List<ChatAttachment> attachments;

  /// The content as the views read it.
  Json toJson() => compact({
    'text': text,
    'attachments': [for (final attachment in attachments) attachment.toJson()],
  });
}

/// A chat message.
@immutable
class ChatItem {
  /// Creates a message.
  const ChatItem({
    required this.id,
    required this.sentAt,
    this.mine = false,
    this.author,
    this.text,
    this.attachments = const [],
    this.status = ChatItemStatus.sent,
    this.statusText,
    this.covered = false,
    this.read = false,
    this.reactions = const [],
  });

  /// Your ID for it.
  final String id;

  /// When it was sent.
  final DateTime sentAt;

  /// Whether the reader wrote it.
  final bool mine;

  /// Who wrote it.
  final ChatAuthor? author;

  /// What it says.
  final String? text;

  /// Its files.
  final List<ChatAttachment> attachments;

  /// Where it is. Someone else's message only shows once it's sent.
  final ChatItemStatus status;

  /// Your own note in place of the usual one for its status, such as why it was refused.
  final String? statusText;

  /// Hides the message behind a cover until the reader chooses to see it.
  ///
  /// Leave [text] and [attachments] out to keep them on your server until then, and return them from
  /// `onReveal`.
  final bool covered;

  /// Whether the other person has read it.
  final bool read;

  /// The reactions to it.
  final List<ChatReaction> reactions;

  /// The message as the views read it.
  Json toJson() => compact({
    'id': id,
    'sentAt': sentAt.millisecondsSinceEpoch,
    'mine': mine,
    'author': author?.toJson(),
    'text': text,
    'attachments': [for (final attachment in attachments) attachment.toJson()],
    'status': status.name,
    'statusText': statusText,
    'covered': covered,
    'read': read,
    'reactions': [for (final reaction in reactions) reaction.toJson()],
  });
}

/// A reason someone can report something for.
@immutable
class ReportReason {
  /// Creates a reason.
  const ReportReason({required this.id, required this.label, this.noteRequired = false});

  /// Your ID for it.
  final String id;

  /// What it says.
  final String label;

  /// Asks for more detail before the report can be sent.
  final bool noteRequired;

  /// The reason as the views read it.
  Json toJson() => {'id': id, 'label': label, 'noteRequired': noteRequired};
}

/// A report someone made.
@immutable
class ReportSubmission<S extends Object?> {
  /// Creates a report.
  const ReportSubmission({required this.reason, required this.note, required this.subject});

  /// The chosen reason's ID.
  final String reason;

  /// What they added, or an empty string.
  final String note;

  /// What's being reported: the dialog's `subject`.
  final S subject;
}

/// Where a photo is.
enum EditorPhotoStatus {
  /// Waiting for a decision.
  checking,

  /// Shown on the profile.
  accepted,

  /// Not allowed.
  refused,
}

/// How `CalmLensPhotoEditor` shows a photo with this moderation [decision].
///
/// A check that failed has no decision: use [EditorPhotoStatus.refused] yourself.
EditorPhotoStatus editorPhotoStatus(String? decision) => switch (decision) {
  'allowed' || 'limited' => EditorPhotoStatus.accepted,
  'age-restricted' || 'blocked' || 'purged' => EditorPhotoStatus.refused,
  _ => EditorPhotoStatus.checking,
};

/// A profile photo.
@immutable
class EditorPhoto {
  /// Creates a photo.
  const EditorPhoto({
    required this.id,
    this.url,
    this.alt,
    this.status = EditorPhotoStatus.accepted,
    this.statusText,
  });

  /// Your ID for it. Use its asset ID, so an upload is replaced by the saved photo.
  final String id;

  /// Where it is. Leave it out for a photo that can't be delivered.
  final String? url;

  /// Describes it.
  final String? alt;

  /// Where it is in moderation.
  final EditorPhotoStatus status;

  /// Your own note in place of the usual one for its status.
  final String? statusText;

  /// The photo as the views read it.
  Json toJson() =>
      compact({'id': id, 'url': url, 'alt': alt, 'status': status.name, 'statusText': statusText});
}

/// A decision a reviewer can make.
enum ReviewQueueDecision {
  /// Shown to everyone.
  allowed('allowed'),

  /// Shown with limits.
  limited('limited'),

  /// Shown only to people who confirmed their age.
  ageRestricted('age-restricted'),

  /// Not shown.
  blocked('blocked');

  const ReviewQueueDecision(this.value);

  /// The decision as the API writes it.
  final String value;
}

/// What a waiting item is.
enum ReviewQueueItemType {
  /// Text.
  text,

  /// A picture.
  image,

  /// A video.
  video,

  /// A sound recording.
  audio,

  /// Any other file.
  file,
}

/// An earlier post a waiting item answers.
@immutable
class ReviewQueueContext {
  /// Creates an earlier post.
  const ReviewQueueContext({required this.text, this.author});

  /// What it said.
  final String text;

  /// Who wrote it.
  final String? author;

  /// The post as the views read it.
  Json toJson() => compact({'text': text, 'author': author});
}

/// Something waiting for a reviewer.
@immutable
class ReviewQueueItem {
  /// Creates a waiting item.
  const ReviewQueueItem({
    required this.id,
    required this.type,
    this.text,
    this.url,
    this.name,
    this.alt,
    this.author,
    this.queuedAt,
    this.reason,
    this.reportNote,
    this.categories = const [],
    this.decision,
    this.context = const [],
  });

  /// Reads an item your server made with `reviewQueueItem`.
  factory ReviewQueueItem.fromJson(Json json) => ReviewQueueItem(
    id: json['id']! as String,
    type: ReviewQueueItemType.values.byName(json['type']! as String),
    text: json['text'] as String?,
    url: json['url'] as String?,
    name: json['name'] as String?,
    alt: json['alt'] as String?,
    author: json['author'] as String?,
    queuedAt: switch (json['queuedAt']) {
      final num time => DateTime.fromMillisecondsSinceEpoch(time.toInt(), isUtc: true),
      final String time => DateTime.parse(time),
      _ => null,
    },
    reason: json['reason'] as String?,
    reportNote: json['reportNote'] as String?,
    categories: [
      for (final category in json['categories'] as List<Object?>? ?? const []) category! as String,
    ],
    decision: json['decision'] as String?,
    context: [
      for (final post in json['context'] as List<Object?>? ?? const [])
        ReviewQueueContext(
          text: (post! as Json)['text']! as String,
          author: (post as Json)['author'] as String?,
        ),
    ],
  );

  /// Your ID for it, such as its asset ID.
  final String id;

  /// What it is.
  final ReviewQueueItemType type;

  /// What it says.
  final String? text;

  /// Where the file is: a signed asset URL from your server.
  final String? url;

  /// The file's name.
  final String? name;

  /// Describes the file.
  final String? alt;

  /// Who posted it.
  final String? author;

  /// When it joined the queue.
  final DateTime? queuedAt;

  /// Why it's in the queue: `sampled`, `uncertain`, `reported`, `held` or your own text.
  final String? reason;

  /// What whoever reported it said.
  final String? reportNote;

  /// What moderation found, in words a reviewer reads.
  final List<String> categories;

  /// The decision as it stands. Changing it needs a note.
  final String? decision;

  /// Earlier posts it answers, oldest first.
  final List<ReviewQueueContext> context;

  /// The item as the views read it.
  Json toJson() => compact({
    'id': id,
    'type': type.name,
    'text': text,
    'url': url,
    'name': name,
    'alt': alt,
    'author': author,
    'queuedAt': queuedAt?.millisecondsSinceEpoch,
    'reason': reason,
    'reportNote': reportNote,
    'categories': categories,
    'decision': decision,
    'context': [for (final post in context) post.toJson()],
  });
}

/// A page of waiting items.
@immutable
class ReviewQueuePage {
  /// Creates a page.
  const ReviewQueuePage({required this.items, this.nextCursor});

  /// The items, oldest first.
  final List<ReviewQueueItem> items;

  /// Where the next page starts, or null on the last.
  final String? nextCursor;

  /// The page as the views read it.
  Json toJson() => {
    'items': [for (final item in items) item.toJson()],
    'nextCursor': nextCursor,
  };
}

/// What a reviewer decided.
@immutable
class ReviewQueueVerdict {
  /// Creates a verdict.
  const ReviewQueueVerdict({required this.decision, required this.note});

  /// The decision.
  final ReviewQueueDecision decision;

  /// Their note, or an empty string.
  final String note;
}

/// Where a player was when it failed.
@immutable
class MediaPlayback {
  /// Creates a position.
  const MediaPlayback({this.position = Duration.zero, this.playing = false});

  /// How far in it was.
  final Duration position;

  /// Whether it was playing.
  final bool playing;
}

/// Captions for a video or a recording.
@immutable
class MediaCaptions {
  /// Creates captions.
  const MediaCaptions({required this.src, this.language});

  /// Where the WebVTT file is.
  final String src;

  /// Their language.
  final String? language;
}

/// A video or audio file or stream for your app's player to play.
@immutable
class MediaPlayerSource {
  /// Creates a source.
  const MediaPlayerSource({
    required this.kind,
    required this.src,
    required this.streaming,
    required this.alt,
    required this.onError,
    required this.onLoad,
    this.poster,
    this.peaks,
    this.captions,
    this.resumeFrom,
  });

  /// `video` or `audio`.
  final String kind;

  /// What to play: the adaptive stream, an HLS playlist, when it's ready, or the file.
  final String src;

  /// Whether [src] is the HLS stream.
  final bool streaming;

  /// Describes the media.
  final String alt;

  /// A preview still: a video's poster or a recording's waveform.
  final String? poster;

  /// A recording's waveform peaks, from 0 to 1.
  final List<double>? peaks;

  /// Captions, when it has some.
  final MediaCaptions? captions;

  /// Where to resume once [src] has loaded, after a failure.
  final MediaPlayback? resumeFrom;

  /// Call it when the player fails, with where it was.
  ///
  /// A stream gives way to the file, and an expired URL to a fresh one from `onExpired`.
  final void Function([MediaPlayback playback]) onError;

  /// Call it once the player has loaded [src].
  final VoidCallback onLoad;
}
