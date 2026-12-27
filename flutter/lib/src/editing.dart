import 'package:flutter/widgets.dart';

import 'host.dart';
import 'models.dart';
import 'widget.dart';

/// The part of a recording that plays, in seconds.
typedef TimelineRange = ({double start, double end});

/// Which end of a [TimelineRange] is moving.
enum RangeEdge {
  /// Where it starts.
  start,

  /// Where it ends.
  end,
}

/// What [CalmLensWaveform] and [CalmLensFilmstrip] both take.
abstract class CalmLensTimeline extends CalmLensWidget {
  /// Creates a timeline.
  const CalmLensTimeline({
    this.currentTime = 0,
    this.duration = 0,
    this.playing = false,
    this.range,
    this.minRange = 0.1,
    this.trackOnly = false,
    this.label,
    this.disabled = false,
    super.messages,
    super.theme,
    super.icons,
    this.onSeek,
    this.onPlayingChange,
    this.onRangeChange,
    super.key,
  });

  /// Your player's position, in seconds.
  final double currentTime;

  /// The recording's length, in seconds.
  final double duration;

  /// Whether your player is playing.
  final bool playing;

  /// Marks the part that plays. With [onRangeChange], it has a handle at each end to trim with.
  final TimelineRange? range;

  /// The shortest [range] the handles leave, in seconds.
  final double minRange;

  /// Leaves out the play button and the times.
  final bool trackOnly;

  /// What it plays, for a screen reader.
  final String? label;

  /// Stops the person from moving through it.
  final bool disabled;

  /// Called with where the person moved to, in seconds. Move your player there.
  final ValueChanged<double>? onSeek;

  /// Called when the person presses play (`true`) or pause.
  final ValueChanged<bool>? onPlayingChange;

  /// Called as the person moves a handle. Pass the range you keep back as [range].
  final void Function(TimelineRange range, RangeEdge moved)? onRangeChange;

  Widget _show(String name, Json options) => CalmLensHost(
    widget: this,
    name: name,
    options: compact({
      ...options,
      'currentTime': currentTime,
      'duration': duration,
      'playing': playing,
      'range': switch (range) {
        (:final start, :final end) => {'start': start, 'end': end},
        null => null,
      },
      'minRange': minRange,
      'trackOnly': trackOnly,
      'label': label,
      'disabled': disabled,
    }),
    callbacks: {
      'onSeek': (payload) => onSeek?.call(_number(payload, 'seconds')),
      'onPlayingChange': (payload) => onPlayingChange?.call(payload['playing']! as bool),
      'onRangeChange': onRangeChange == null
          ? null
          : (payload) => onRangeChange!((
              start: _number(payload, 'start'),
              end: _number(payload, 'end'),
            ), RangeEdge.values.byName(payload['moved']! as String)),
    },
    fitsContent: true,
    drags: ViewDrags.sideways,
  );
}

double _number(Json payload, String key) => (payload[key]! as num).toDouble();

/// A sound's waveform, which is also its controls: press play, and tap or drag along it to seek.
///
/// Give it your player's time, and move the player in [onSeek] and [onPlayingChange].
class CalmLensWaveform extends CalmLensTimeline {
  /// Shows a waveform.
  const CalmLensWaveform({
    required this.peaks,
    super.currentTime,
    super.duration,
    super.playing,
    super.range,
    super.minRange,
    super.trackOnly,
    super.label,
    super.disabled,
    super.messages,
    super.theme,
    super.icons,
    super.onSeek,
    super.onPlayingChange,
    super.onRangeChange,
    super.key,
  });

  /// How loud it is along its length, each from 0 to 1.
  final List<double> peaks;

  @override
  Widget build(BuildContext context) => _show('waveform', {'peaks': peaks});
}

/// A video's frames along its length, which are also its controls: press play, and tap or drag
/// along them to seek.
///
/// Give it your player's time, and move the player in [onSeek] and [onPlayingChange].
class CalmLensFilmstrip extends CalmLensTimeline {
  /// Shows a filmstrip.
  const CalmLensFilmstrip({
    required this.src,
    super.currentTime,
    super.duration,
    super.playing,
    super.range,
    super.minRange,
    super.trackOnly,
    super.label,
    super.disabled,
    super.messages,
    super.theme,
    super.icons,
    super.onSeek,
    super.onPlayingChange,
    super.onRangeChange,
    super.key,
  });

  /// The video's URL.
  final String src;

  @override
  Widget build(BuildContext context) => _show('filmstrip', {'src': src});
}

/// The shape of an [ImageCrop].
enum CropShape {
  /// A rectangle.
  rectangle,

  /// A circle.
  circle,
}

/// The part of an image to keep, in the image's own pixels before it's turned, and how to turn it.
@immutable
class ImageCrop {
  /// Creates a crop.
  const ImageCrop({
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    this.rotate = 0,
    this.mirrored = false,
    this.shape = CropShape.rectangle,
  });

  /// Reads a crop a view sent.
  factory ImageCrop.fromJson(Json json) => ImageCrop(
    x: _number(json, 'x'),
    y: _number(json, 'y'),
    width: _number(json, 'width'),
    height: _number(json, 'height'),
    rotate: (json['rotate'] as num?)?.toInt() ?? 0,
    mirrored: json['flip'] == 'h',
    shape: json['shape'] == 'circle' ? CropShape.circle : CropShape.rectangle,
  );

  /// How far its left edge is from the image's.
  final double x;

  /// How far its top edge is from the image's.
  final double y;

  /// How wide it is.
  final double width;

  /// How tall it is.
  final double height;

  /// How far to turn it clockwise, after any mirroring: 0, 90, 180 or 270.
  final int rotate;

  /// Whether it's mirrored left to right.
  final bool mirrored;

  /// Its shape.
  final CropShape shape;

  /// The crop as a CDN transform, to deliver the image cropped without uploading it again.
  ///
  /// Pass it as an image's `transform`, with a `width` or a `format` added as you would to any
  /// other. A circle's corners are transparent, in formats that can be.
  Map<String, Object?> get transform => {
    'trim': {'left': x, 'top': y, 'width': width, 'height': height},
    if (rotate != 0) 'rotate': rotate,
    if (mirrored) 'flip': 'h',
    if (shape == CropShape.circle) 'radius': 'max',
  };

  /// The crop as the views read it.
  Json toJson() => {
    'x': x,
    'y': y,
    'width': width,
    'height': height,
    'rotate': rotate,
    if (mirrored) 'flip': 'h',
    'shape': shape.name,
  };
}

/// Chooses what part of an image to keep: drag its corners, pick a shape, zoom, turn and mirror it.
///
/// It doesn't change the image. [ImageCrop.transform] delivers it cropped from the CDN.
class CalmLensCropper extends CalmLensWidget {
  /// Shows a cropper.
  const CalmLensCropper({
    required this.src,
    this.imageSize,
    this.value,
    this.aspectRatio,
    this.shapes = const [CropShape.rectangle],
    this.label,
    this.disabled = false,
    super.messages,
    super.theme,
    super.icons,
    this.onChange,
    super.key,
  });

  /// The image's URL.
  final String src;

  /// The image's full size, when [src] is a smaller copy of it, so crops are in its own pixels.
  final Size? imageSize;

  /// The crop to show. Without one, it starts with as much of the image as it can keep.
  final ImageCrop? value;

  /// The only width over height to offer for a rectangle.
  final double? aspectRatio;

  /// The shapes to offer, the first already chosen.
  final List<CropShape> shapes;

  /// Names the cropper for a screen reader.
  final String? label;

  /// Stops changes to the crop.
  final bool disabled;

  /// Called as the crop changes, while it's dragged too.
  final ValueChanged<ImageCrop>? onChange;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'cropper',
    options: compact({
      'src': src,
      'imageSize': switch (imageSize) {
        Size(:final width, :final height) => {'width': width, 'height': height},
        null => null,
      },
      'value': value?.toJson(),
      'aspectRatio': aspectRatio,
      'shapes': [for (final shape in shapes) shape.name],
      'label': label,
      'disabled': disabled,
    }),
    callbacks: {'onChange': (crop) => onChange?.call(ImageCrop.fromJson(crop))},
    fitsContent: true,
    drags: ViewDrags.all,
  );
}

/// A PDF's pages in a row.
///
/// With [onPagesChange] they can be dragged into order, left out and added back, and [onSelect] says
/// which one was picked.
class CalmLensPageStrip extends CalmLensWidget {
  /// Shows a PDF's pages.
  const CalmLensPageStrip({
    required this.src,
    this.pages,
    this.selected,
    this.rotate = 0,
    this.label,
    this.disabled = false,
    super.messages,
    super.theme,
    super.icons,
    this.onPagesChange,
    this.onSelect,
    super.key,
  });

  /// The PDF's URL.
  final String src;

  /// The pages to keep, in order, from 1; all of them by default.
  final List<int>? pages;

  /// The page that is shown elsewhere, such as in a preview.
  final int? selected;

  /// Turns the pages it keeps clockwise: 0, 90, 180 or 270.
  final int rotate;

  /// Names the pages for a screen reader.
  final String? label;

  /// Stops changes to the pages.
  final bool disabled;

  /// Called when pages are moved, left out or added back. Without it, pages can only be picked.
  final ValueChanged<List<int>>? onPagesChange;

  /// Called with the page the person picked.
  final ValueChanged<int>? onSelect;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'page-strip',
    options: compact({
      'src': src,
      'pages': pages,
      'selected': selected,
      'rotate': rotate,
      'label': label,
      'disabled': disabled,
    }),
    callbacks: {
      'onPagesChange': onPagesChange == null
          ? null
          : (payload) => onPagesChange!([
              for (final page in payload['pages']! as List<Object?>) (page! as num).toInt(),
            ]),
      'onSelect': (payload) => onSelect?.call((payload['page']! as num).toInt()),
    },
    fitsContent: true,
    drags: ViewDrags.sideways,
  );
}
