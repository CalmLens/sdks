import 'package:flutter/widgets.dart';

import 'host.dart';
import 'models.dart';
import 'widget.dart';

/// How much of an asset to show.
enum AssetDisplay {
  /// All of it.
  full,

  /// Its still.
  preview,
}

/// Shows any asset from its URL.
///
/// Age-restricted content stays behind its notice until the viewer reveals it, and content that isn't
/// available shows a notice instead. Give it a size, with a [SizedBox] or an [AspectRatio].
class CalmLensAsset extends CalmLensWidget {
  /// Shows an asset.
  const CalmLensAsset({
    required this.src,
    this.alt,
    this.display = AssetDisplay.full,
    this.viewerClaims,
    this.lens,
    this.transform,
    this.widths,
    this.stream = true,
    super.messages,
    super.theme,
    super.icons,
    this.onExpired,
    this.onOpen,
    this.playerBuilder,
    super.key,
  });

  /// The asset's URL, public or signed by your server.
  final String src;

  /// Describes the content; the asset's own alt text by default, `''` for decoration.
  final String? alt;

  /// How much of it to show.
  final AssetDisplay display;

  /// Who's looking.
  final ViewerClaims? viewerClaims;

  /// A lens for images.
  final String? lens;

  /// An image transform: a selector such as `fit=cover`, or a map of options.
  final Object? transform;

  /// The widths to offer images at.
  final List<int>? widths;

  /// Whether video and audio play their adaptive stream once it's ready.
  final bool stream;

  /// Returns a fresh URL once a signed one expires. Your server signs it.
  final Future<String> Function()? onExpired;

  /// Opens video, audio, documents and websites on iOS and Android, in place of the system.
  final ValueChanged<String>? onOpen;

  /// Plays video and audio in your app's own player on iOS and Android.
  ///
  /// Without it they show a still, with a button that opens them. The web always has a player.
  final Widget Function(BuildContext context, MediaPlayerSource source)? playerBuilder;

  @override
  Widget build(BuildContext context) => _AssetHost(this);
}

/// Shows an asset, with the app's player over it.
class _AssetHost extends StatefulWidget {
  const _AssetHost(this.asset);

  final CalmLensAsset asset;

  @override
  State<_AssetHost> createState() => _AssetHostState();
}

class _AssetHostState extends State<_AssetHost> {
  ViewLink? _link;
  MediaPlayerSource? _source;

  Object? _showSource(Json payload) {
    if (!mounted) return null;
    final source = payload['source'] as Json?;
    setState(() => _source = source == null ? null : _sourceFrom(source));
    return null;
  }

  MediaPlayerSource _sourceFrom(Json source) => MediaPlayerSource(
    kind: source['kind']! as String,
    src: source['src']! as String,
    streaming: source['streaming']! as bool,
    alt: source['alt'] as String? ?? '',
    poster: source['poster'] as String?,
    peaks: (source['peaks'] as List<Object?>?)?.map((peak) => (peak! as num).toDouble()).toList(),
    captions: switch (source['captions']) {
      {'src': final String src, 'language': final String? language} => MediaCaptions(
        src: src,
        language: language,
      ),
      _ => null,
    },
    resumeFrom: switch (source['resumeFrom']) {
      {'position': final num position, 'playing': final bool playing} => MediaPlayback(
        position: Duration(microseconds: (position * Duration.microsecondsPerSecond).round()),
        playing: playing,
      ),
      _ => null,
    },
    onError: ([playback = const MediaPlayback()]) => _link?.mediaFailed(playback),
    onLoad: () => _link?.mediaLoaded(),
  );

  @override
  Widget build(BuildContext context) {
    final asset = widget.asset;
    final builder = asset.playerBuilder;
    final host = CalmLensHost(
      widget: asset,
      name: 'asset',
      options: compact({
        'src': asset.src,
        'alt': asset.alt,
        'display': asset.display.name,
        'viewerClaims': asset.viewerClaims?.toJson(),
        'lens': asset.lens,
        'transform': asset.transform,
        'widths': asset.widths,
        'stream': asset.stream,
      }),
      callbacks: {
        'onExpired': asset.onExpired == null ? null : (_) => asset.onExpired!(),
        'onOpen': asset.onOpen == null
            ? null
            : (payload) {
                asset.onOpen!(payload['url']! as String);
                return null;
              },
        'onMediaSource': builder == null ? null : _showSource,
      },
      playsVideo: true,
      onLink: (link) => _link = link,
    );
    return Stack(
      fit: StackFit.expand,
      children: [
        host,
        if (_source case final source? when builder != null) builder(context, source),
      ],
    );
  }
}

/// How an image fills its space.
enum ImageContentMode {
  /// All of it shows.
  fit,

  /// It covers the space, and its edges can be cut off.
  fill,
}

/// Shows an image at the width its space needs.
///
/// Give it a size, with a [SizedBox] or an [AspectRatio].
class CalmLensImage extends CalmLensWidget {
  /// Shows an image.
  const CalmLensImage({
    required this.src,
    this.alt = '',
    this.widths,
    this.lens,
    this.transform,
    this.viewerClaims,
    this.contentMode = ImageContentMode.fit,
    super.theme,
    super.icons,
    this.onLoad,
    this.onError,
    super.key,
  });

  /// The asset's URL.
  final String src;

  /// Describes the image; `''` for decoration.
  final String alt;

  /// The widths to offer it at.
  final List<int>? widths;

  /// A lens to show it through.
  final String? lens;

  /// A transform: a selector such as `fit=cover`, or a map of options.
  final Object? transform;

  /// Who's looking.
  final ViewerClaims? viewerClaims;

  /// How it fills its space.
  final ImageContentMode contentMode;

  /// Called once it has loaded.
  final VoidCallback? onLoad;

  /// Called when it can't load.
  final VoidCallback? onError;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'image',
    options: compact({
      'src': src,
      'alt': alt,
      'widths': widths,
      'lens': lens,
      'transform': transform,
      'viewerClaims': viewerClaims?.toJson(),
      'contentMode': contentMode.name,
    }),
    callbacks: {'onLoad': telling(onLoad), 'onError': telling(onError)},
  );
}

/// Plays a video, with its captions.
///
/// Give it a size, with a [SizedBox] or an [AspectRatio].
class CalmLensVideo extends CalmLensWidget {
  /// Shows a video.
  const CalmLensVideo({
    required this.src,
    this.alt,
    this.stream = true,
    this.captions = true,
    this.viewerClaims,
    super.messages,
    super.theme,
    super.icons,
    super.key,
  });

  /// The asset's URL.
  final String src;

  /// Describes the video.
  final String? alt;

  /// Whether to play its adaptive stream once it's ready.
  final bool stream;

  /// Whether to offer its captions.
  final bool captions;

  /// Who's looking.
  final ViewerClaims? viewerClaims;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'video',
    options: compact({
      'src': src,
      'alt': alt,
      'stream': stream,
      'captions': captions,
      'viewerClaims': viewerClaims?.toJson(),
    }),
    playsVideo: true,
  );
}

/// Plays a sound recording, with its waveform and captions.
///
/// Give it a size, with a [SizedBox].
class CalmLensAudio extends CalmLensWidget {
  /// Shows a recording.
  const CalmLensAudio({
    required this.src,
    this.alt,
    this.stream = true,
    this.captions = true,
    this.waveform = true,
    this.viewerClaims,
    super.messages,
    super.theme,
    super.icons,
    super.key,
  });

  /// The asset's URL.
  final String src;

  /// Describes the recording.
  final String? alt;

  /// Whether to play its adaptive stream once it's ready.
  final bool stream;

  /// Whether to show its captions.
  final bool captions;

  /// Whether to show its waveform, which seeks when tapped.
  final bool waveform;

  /// Who's looking.
  final ViewerClaims? viewerClaims;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'audio',
    options: compact({
      'src': src,
      'alt': alt,
      'stream': stream,
      'captions': captions,
      'waveform': waveform,
      'viewerClaims': viewerClaims?.toJson(),
    }),
    playsVideo: true,
  );
}
