import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import 'host.dart';
import 'models.dart';
import 'tokens.dart';
import 'widget.dart';

/// Which reviews come first.
enum ReviewSort {
  /// The latest.
  newest,

  /// The most helpful.
  top,

  /// Those with the most stars.
  highest,

  /// Those with the fewest stars.
  lowest,
}

/// A comment thread: its comments and replies, likes, edits, reports, and a composer for signed-in
/// readers.
///
/// It's as tall as its comments, so put it in something that scrolls, such as a
/// [SingleChildScrollView].
class CalmLensComments extends CalmLensConnectedWidget {
  /// Shows a comment thread.
  const CalmLensComments({
    required this.projectId,
    required this.thread,
    this.namespace,
    this.url,
    this.title,
    super.token,
    super.getToken,
    super.tokenUrl,
    this.live = true,
    super.baseUrl,
    super.cdnBaseUrl,
    super.messages,
    super.theme,
    super.icons,
    this.onCommentPosted,
    super.key,
  });

  /// The project's ID. Turn on Native apps in its settings.
  final String projectId;

  /// The thread's key, such as an article's ID.
  final String thread;

  /// Keeps apart discussions that share a thread key; `default` by default.
  final String? namespace;

  /// The page's URL, kept with a new thread.
  final String? url;

  /// The page's title, kept with a new thread.
  final String? title;

  /// Whether to show others' comments, edits and removals as they happen.
  final bool live;

  /// Called with each comment the reader posts.
  final ValueChanged<PostedComment>? onCommentPosted;

  @override
  Widget build(BuildContext context) => _SignedInHost(
    thread: this,
    name: 'comments',
    tokens: tokens({'projectId': projectId}),
    options: compact({
      'projectId': projectId,
      'thread': thread,
      'namespace': namespace,
      'url': url,
      'title': title,
      'live': live,
    }),
    callbacks: {
      'onCommentPosted': (comment) => onCommentPosted?.call(PostedComment.fromJson(comment)),
    },
  );
}

/// A reviews section: star ratings and their breakdown, filters, sorting, and a form to write one.
///
/// It's as tall as its reviews, so put it in something that scrolls, such as a
/// [SingleChildScrollView].
class CalmLensReviews extends CalmLensConnectedWidget {
  /// Shows a reviews section.
  const CalmLensReviews({
    required this.projectId,
    required this.thread,
    this.namespace,
    this.url,
    this.title,
    super.token,
    super.getToken,
    super.tokenUrl,
    this.sort,
    this.showTitle = true,
    this.allowReplies = true,
    this.live = true,
    super.baseUrl,
    super.cdnBaseUrl,
    super.messages,
    super.theme,
    super.icons,
    this.onReviewPosted,
    super.key,
  });

  /// The project's ID. Turn on Native apps in its settings.
  final String projectId;

  /// The thread's key, such as a product's ID.
  final String thread;

  /// Keeps apart threads that share a key; `reviews` by default.
  final String? namespace;

  /// The page's URL, kept with a new thread.
  final String? url;

  /// The page's title, kept with a new thread.
  final String? title;

  /// Which reviews come first; the project's own setting by default.
  final ReviewSort? sort;

  /// Whether the form asks for a headline.
  final bool showTitle;

  /// Whether to show replies under reviews.
  final bool allowReplies;

  /// Whether to show others' reviews, edits and removals as they happen.
  final bool live;

  /// Called with each review or reply the reader posts.
  final ValueChanged<PostedReview>? onReviewPosted;

  @override
  Widget build(BuildContext context) => _SignedInHost(
    thread: this,
    name: 'reviews',
    tokens: tokens({'projectId': projectId}),
    options: compact({
      'projectId': projectId,
      'thread': thread,
      'namespace': namespace,
      'url': url,
      'title': title,
      'sort': sort?.name,
      'showTitle': showTitle,
      'allowReplies': allowReplies,
      'live': live,
    }),
    callbacks: {'onReviewPosted': (review) => onReviewPosted?.call(PostedReview.fromJson(review))},
  );
}

/// A thread for a reader who may be signed in.
///
/// It waits for the reader's first token before it shows the thread, so someone who's signed in
/// isn't shown it as signed out.
class _SignedInHost extends StatefulWidget {
  const _SignedInHost({
    required this.thread,
    required this.name,
    required this.tokens,
    required this.options,
    required this.callbacks,
  });

  final CalmLensConnectedWidget thread;
  final String name;
  final TokenSource tokens;
  final Json options;
  final Map<String, ViewCallback?> callbacks;

  @override
  State<_SignedInHost> createState() => _SignedInHostState();
}

class _SignedInHostState extends State<_SignedInHost> {
  String? _fetched;
  bool _waiting = false;
  int _asked = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(_SignedInHost old) {
    super.didUpdateWidget(old);
    // A new closure isn't a new reader, but another project, endpoint or kind of source is.
    final before = old.tokens;
    final now = widget.tokens;
    if (before.body['projectId'] != now.body['projectId'] ||
        before.token != now.token ||
        before.tokenUrl != now.tokenUrl ||
        (before.getToken == null) != (now.getToken == null)) {
      _load();
    }
  }

  void _load() {
    final asked = ++_asked;
    final source = widget.tokens.fetch;
    _fetched = null;
    // The web component waits for its own first token.
    _waiting = source != null && !kIsWeb;
    if (!_waiting) return;
    source!().then((token) => _loaded(asked, token), onError: (Object _) => _loaded(asked, null));
  }

  void _loaded(int asked, String? token) {
    if (!mounted || asked != _asked) return;
    setState(() {
      _fetched = token;
      _waiting = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_waiting) return const SizedBox.shrink();
    return CalmLensHost(
      widget: widget.thread,
      name: widget.name,
      tokens: widget.tokens,
      options: compact({...widget.options, 'token': widget.tokens.token ?? _fetched}),
      callbacks: widget.callbacks,
      fitsContent: true,
    );
  }
}

/// Options for a chat's message box.
@immutable
class ChatComposerOptions {
  /// Creates options for the message box.
  const ChatComposerOptions({
    this.defaultValue,
    this.placeholder,
    this.maxLength,
    this.attachments = false,
    this.accept,
    this.multiple,
    this.maxFiles,
    this.projectId,
    this.uploaderId,
    this.token,
    this.getToken,
    this.tokenUrl,
    this.messages,
  });

  /// The text the box starts with. A later change to it does nothing.
  final String? defaultValue;

  /// What the empty box says.
  final String? placeholder;

  /// The longest message, in characters.
  final int? maxLength;

  /// Whether it takes files. They upload through [uploaderId] before `onSend`, which gets their IDs.
  final bool attachments;

  /// The MIME types it takes; images and videos by default.
  final List<String>? accept;

  /// Whether it takes more than one file.
  final bool? multiple;

  /// The most files it takes.
  final int? maxFiles;

  /// The project's ID.
  final String? projectId;

  /// The uploader the files go through.
  final String? uploaderId;

  /// A client token (`clct_…`) your server signed, when the uploader needs one.
  final String? token;

  /// Fetches a client token from your server when it's needed, instead of [token].
  final GetToken? getToken;

  /// An endpoint on your server that answers a `POST` of `{"uploaderId": …}` with `{"token": …}`, when
  /// [token] and [getToken] aren't given.
  final String? tokenUrl;

  /// The message box's own text, by message key.
  final Map<String, String>? messages;

  Json _toJson() => compact({
    'defaultValue': defaultValue,
    'placeholder': placeholder,
    'maxLength': maxLength,
    'attachments': attachments,
    'accept': accept,
    'multiple': multiple,
    'maxFiles': maxFiles,
    'projectId': projectId,
    'uploaderId': uploaderId,
    'token': token,
    'messages': messages,
  });
}

/// A conversation: its messages, and a box to write one.
///
/// It shows what moderation did to each message, and sends and receives through your own chat
/// service. Give it a height, with an [Expanded] or a [SizedBox]: its messages scroll within it.
class CalmLensChat extends CalmLensWidget {
  /// Shows a conversation.
  const CalmLensChat({
    required this.items,
    this.label,
    this.hasOlder = false,
    this.typing = const [],
    this.disabled = false,
    this.composer = const ChatComposerOptions(),
    this.reactionChoices,
    super.messages,
    super.theme,
    super.icons,
    this.onSend,
    this.onRetry,
    this.onReveal,
    this.onReport,
    this.onReact,
    this.onLoadOlder,
    this.onTyping,
    super.key,
  });

  /// The messages, oldest first. Pass new ones as they arrive from your chat service.
  final List<ChatItem> items;

  /// Names the list of messages for a screen reader, such as `Chat with Sam`.
  final String? label;

  /// Whether to offer earlier messages.
  final bool hasOlder;

  /// Who's typing.
  final List<String> typing;

  /// Stops the reader from writing.
  final bool disabled;

  /// Options for the message box.
  final ChatComposerOptions composer;

  /// The emoji offered with [onReact]; five common ones by default.
  final List<ChatReactionChoice>? reactionChoices;

  /// Sends a message through your server. An error keeps what was written.
  ///
  /// There's no message box without it.
  final Future<void> Function(ComposerSubmission message)? onSend;

  /// Sends a failed message again.
  final Future<void> Function(ChatItem item)? onRetry;

  /// The reader chose to see a covered message. Return its content if you held it back.
  final Future<ChatRevealed?> Function(ChatItem item)? onReveal;

  /// The reader wants to report a message.
  final ValueChanged<ChatItem>? onReport;

  /// The reader reacted to a message, or took their reaction back, with a null `emoji`.
  final Future<void> Function(ChatItem item, String? emoji)? onReact;

  /// Loads earlier messages.
  final Future<void> Function()? onLoadOlder;

  /// The reader is typing. Called at most every three seconds.
  final VoidCallback? onTyping;

  /// Runs [run] with the message a view named, if it's still there.
  ViewCallback _with(Future<Object?>? Function(ChatItem item, Json payload) run) => (payload) {
    for (final item in items) {
      if (item.id == payload['id']) return run(item, payload);
    }
    return null;
  };

  @override
  Widget build(BuildContext context) {
    final tokens = TokenSource(
      token: composer.token,
      getToken: composer.getToken,
      tokenUrl: composer.tokenUrl,
      body: {'uploaderId': composer.uploaderId},
    );
    return CalmLensHost(
      widget: this,
      name: 'chat',
      options: compact({
        'items': [for (final item in items) item.toJson()],
        'label': label,
        'hasOlder': hasOlder,
        'typing': typing,
        'disabled': disabled,
        'composer': composer._toJson(),
        'reactionChoices': reactionChoices?.map((choice) => choice.toJson()).toList(),
      }),
      callbacks: {
        'getToken': tokens.callback,
        'onSend': onSend == null
            ? null
            : (message) => onSend!(ComposerSubmission.fromJson(message)),
        'onRetry': onRetry == null ? null : _with((item, _) => onRetry!(item)),
        'onReveal': onReveal == null
            ? null
            : _with((item, _) async => (await onReveal!(item))?.toJson()),
        'onReport': onReport == null
            ? null
            : _with((item, _) {
                onReport!(item);
                return null;
              }),
        'onReact': onReact == null
            ? null
            : _with((item, payload) => onReact!(item, payload['emoji'] as String?)),
        'onLoadOlder': onLoadOlder == null ? null : (_) => onLoadOlder!(),
        'onTyping': telling(onTyping),
      },
      drags: ViewDrags.all,
      playsVideo: true,
    );
  }
}
