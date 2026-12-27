import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'host.dart';
import 'models.dart';

const _viewType = 'com.calmlens/view';

// The view sees a touch only once Flutter hands it over, and then waits for a long press of its own.
// So it gets one that rests briefly, and the page keeps one that moves at once.
final _held = Factory<LongPressGestureRecognizer>(
  () => LongPressGestureRecognizer(duration: kPressTimeout),
);

/// The SwiftUI or Jetpack Compose view.
class PlatformHostView extends StatefulWidget {
  /// Creates the view.
  const PlatformHostView({
    required this.owner,
    required this.drags,
    required this.playsVideo,
    required this.onLink,
    super.key,
  });

  /// What to show, and where its calls go.
  final ViewOwner owner;

  /// Which drags go to the view.
  final ViewDrags drags;

  /// Whether it can show a video.
  final bool playsVideo;

  /// Called with the view once it's on screen, and with null once it's gone.
  final void Function(ViewLink? link) onLink;

  @override
  State<PlatformHostView> createState() => _PlatformHostViewState();
}

class _PlatformHostViewState extends State<PlatformHostView> {
  _ChannelLink? _link;

  void _created(int id) {
    if (!mounted) return;
    _link?.close();
    _link = _ChannelLink(id, () => widget.owner);
    widget.onLink(_link);
  }

  @override
  void dispose() {
    _link?.close();
    super.dispose();
  }

  Set<Factory<OneSequenceGestureRecognizer>> get _gestures => switch (widget.drags) {
    ViewDrags.none => const {},
    ViewDrags.held => {_held},
    ViewDrags.sideways => const {Factory(HorizontalDragGestureRecognizer.new)},
    ViewDrags.all => const {Factory(EagerGestureRecognizer.new)},
  };

  @override
  Widget build(BuildContext context) => switch (defaultTargetPlatform) {
    TargetPlatform.iOS => UiKitView(
      viewType: _viewType,
      gestureRecognizers: _gestures,
      onPlatformViewCreated: _created,
    ),
    TargetPlatform.android when widget.playsVideo => PlatformViewLink(
      viewType: _viewType,
      surfaceFactory: (context, controller) => AndroidViewSurface(
        controller: controller as AndroidViewController,
        gestureRecognizers: _gestures,
        hitTestBehavior: PlatformViewHitTestBehavior.opaque,
      ),
      // A video draws on a surface of its own, which only shows in the view hierarchy itself.
      onCreatePlatformView: (params) {
        final controller = PlatformViewsService.initExpensiveAndroidView(
          id: params.id,
          viewType: _viewType,
          layoutDirection: Directionality.maybeOf(context) ?? TextDirection.ltr,
          onFocus: () => params.onFocusChanged(true),
        );
        controller
          ..addOnPlatformViewCreatedListener(params.onPlatformViewCreated)
          ..addOnPlatformViewCreatedListener(_created);
        unawaited(controller.create());
        return controller;
      },
    ),
    TargetPlatform.android => AndroidView(
      viewType: _viewType,
      gestureRecognizers: _gestures,
      onPlatformViewCreated: _created,
    ),
    _ => throw UnsupportedError('CalmLens widgets run on iOS, Android and the web.'),
  };
}

class _ChannelLink extends ViewLink {
  _ChannelLink(int id, this._owner) : _channel = MethodChannel('com.calmlens/view_$id') {
    _channel.setMethodCallHandler(_handle);
  }

  final MethodChannel _channel;
  final ViewOwner Function() _owner;

  Future<Object?> _handle(MethodCall call) async {
    switch (call.method) {
      case 'height':
        _owner().resized((call.arguments as num).toDouble());
        return null;
      case 'focused':
        final [left, top, right, bottom] = [
          for (final side in call.arguments as List<Object?>) (side! as num).toDouble(),
        ];
        _owner().focused(Rect.fromLTRB(left, top, right, bottom));
        return null;
      case 'call':
        final request = call.arguments as Map<Object?, Object?>;
        final payload = jsonDecode(request['payload']! as String) as Json;
        try {
          return jsonEncode(await _owner().call(request['name']! as String, payload));
        } on CalmLensException catch (error) {
          throw PlatformException(code: 'callback', message: error.message);
        } catch (error, stack) {
          // The person sees the widget's own message, so the app's logs get the error.
          FlutterError.reportError(
            FlutterErrorDetails(exception: error, stack: stack, library: 'calmlens'),
          );
          throw PlatformException(code: 'callback');
        }
      default:
        throw MissingPluginException();
    }
  }

  void _send(String method, [Object? arguments]) =>
      unawaited(_channel.invokeMethod<void>(method, arguments));

  @override
  void update() {
    final owner = _owner();
    _send('update', {'widget': owner.widgetName, 'options': jsonEncode(owner.options)});
  }

  @override
  void mediaFailed(MediaPlayback playback) => _send('mediaFailed', {
    'position': playback.position.inMicroseconds / Duration.microsecondsPerSecond,
    'playing': playback.playing,
  });

  @override
  void mediaLoaded() => _send('mediaLoaded');

  void close() => _channel.setMethodCallHandler(null);
}
