import 'dart:async';
import 'dart:convert';

import 'package:flutter/widgets.dart';

import 'models.dart';
import 'tokens.dart';
import 'view.dart' if (dart.library.js_interop) 'view_web.dart';
import 'widget.dart';

/// Answers a view's call to one of the app's callbacks.
typedef ViewCallback = FutureOr<Object?> Function(Json payload);

/// Runs a callback that takes and answers nothing; null when the app gave none.
ViewCallback? telling(VoidCallback? callback) => callback == null
    ? null
    : (_) {
        callback();
        return null;
      };

/// Which drags over a widget go to it rather than to the page it's on.
enum ViewDrags {
  /// None: the page scrolls. For a widget as tall as its content.
  none,

  /// Those that start with a long press, such as moving a photo.
  held,

  /// Those along it, such as moving through a recording.
  sideways,

  /// All of them, for a widget that scrolls.
  all,
}

/// What a platform's view needs to know, and how it reaches the app.
abstract interface class ViewOwner {
  /// Which widget to show.
  String get widgetName;

  /// The widget's options, as JSON values.
  Json get options;

  /// Runs the app's callback, and returns what it resolves to as JSON values.
  Future<Object?> call(String name, Json payload);

  /// The height the widget's content takes.
  void resized(double height);

  /// The person is typing in a field at [area] of the widget, which needs to be on screen.
  void focused(Rect area);
}

/// Reaches a view that's on screen.
abstract class ViewLink {
  /// Shows the owner's latest options.
  void update();

  /// Tells an asset its player failed.
  void mediaFailed(MediaPlayback playback) {}

  /// Tells an asset its player loaded.
  void mediaLoaded() {}
}

/// Shows a CalmLens widget with the platform's own view.
class CalmLensHost extends StatefulWidget {
  /// Creates a host.
  const CalmLensHost({
    required this.widget,
    required this.name,
    required this.options,
    this.callbacks = const {},
    this.tokens,
    this.fitsContent = false,
    this.drags = ViewDrags.none,
    this.playsVideo = false,
    this.onLink,
    super.key,
  });

  /// The app's widget, for what every one takes.
  final CalmLensWidget widget;

  /// Which widget to show.
  final String name;

  /// The widget's options, without those that weren't given.
  final Json options;

  /// The callbacks the app gave.
  final Map<String, ViewCallback?> callbacks;

  /// Where the widget's client tokens come from.
  final TokenSource? tokens;

  /// Whether the widget is as tall as its content.
  final bool fitsContent;

  /// Which drags go to the widget.
  final ViewDrags drags;

  /// Whether the widget can show a video, which some Android views draw on their own surface.
  final bool playsVideo;

  /// Called with the view once it's on screen, and with null once it's gone.
  final void Function(ViewLink? link)? onLink;

  @override
  State<CalmLensHost> createState() => _CalmLensHostState();
}

class _CalmLensHostState extends State<CalmLensHost>
    with AutomaticKeepAliveClientMixin, WidgetsBindingObserver
    implements ViewOwner {
  ViewLink? _link;
  double? _height;

  // A widget as tall as its content can hold a draft or an upload, so a list keeps it.
  @override
  bool get wantKeepAlive => widget.fitsContent;

  @override
  String get widgetName => widget.name;

  Map<String, ViewCallback?> get _callbacks => {
    'getToken': widget.tokens?.callback,
    ...widget.callbacks,
  };

  @override
  Json get options => compact({
    'token': widget.tokens?.token,
    ...widget.options,
    if (widget.widget case CalmLensConnectedWidget(:final baseUrl, :final cdnBaseUrl)) ...{
      'baseUrl': baseUrl,
      'cdnBaseUrl': cdnBaseUrl,
    },
    'theme': widget.widget.theme?.toJson(),
    'icons': iconsJson(widget.widget.icons),
    'messages': widget.widget.messages,
    'callbacks': [
      for (final MapEntry(:key, :value) in _callbacks.entries)
        if (value != null) key,
    ],
  });

  @override
  Future<Object?> call(String name, Json payload) async {
    if (!mounted) return null;
    return await _callbacks[name]?.call(payload);
  }

  @override
  void resized(double height) {
    if (!mounted || !widget.fitsContent || height <= 0) return;
    if (_height case final current? when (current - height).abs() < 0.5) return;
    setState(() => _height = height);
  }

  /// The field the person just moved to, until the keyboard has had time to open.
  Rect? _field;
  Timer? _settled;

  @override
  void focused(Rect area) {
    if (!mounted) return;
    _field = area;
    _settled?.cancel();
    _settled = Timer(const Duration(seconds: 1), () => _field = null);
    _showField();
  }

  // The keyboard makes the page shorter after the field takes focus.
  @override
  void didChangeMetrics() {
    if (_field == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) => _showField());
  }

  void _showField() {
    final field = _field;
    if (!mounted || field == null) return;
    // Room for the line under the field, such as how many characters are left.
    context.findRenderObject()?.showOnScreen(
      rect: field.inflate(24),
      duration: const Duration(milliseconds: 100),
    );
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _settled?.cancel();
    super.dispose();
  }

  @override
  void didUpdateWidget(CalmLensHost oldWidget) {
    super.didUpdateWidget(oldWidget);
    // The callbacks are looked up as they're called, so only a change to the options is news.
    final now = jsonEncode(options);
    if (now != _shown) _update(now);
  }

  String? _shown;
  void _update(String options) {
    if (_link == null) return;
    _shown = options;
    _link!.update();
  }

  void _linked(ViewLink? link) {
    if (link == null && !mounted) return;
    _link = link;
    widget.onLink?.call(link);
    if (link != null) _update(jsonEncode(options));
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final view = PlatformHostView(
      owner: this,
      drags: widget.drags,
      playsVideo: widget.playsVideo,
      onLink: _linked,
    );
    // It needs some height to be laid out in, before it says how much it takes.
    return widget.fitsContent ? SizedBox(height: _height ?? 1, child: view) : view;
  }
}
