import 'package:flutter/widgets.dart';

/// The widgets' colours and corner radius.
///
/// Anything left out keeps the platform's own colour, so the widgets follow light and dark mode.
@immutable
class CalmLensTheme {
  /// Creates a theme from the settings to change.
  const CalmLensTheme({
    this.accent,
    this.accentText,
    this.text,
    this.muted,
    this.border,
    this.surface,
    this.background,
    this.success,
    this.warning,
    this.danger,
    this.radius,
  });

  /// Buttons, links and the progress bar.
  final Color? accent;

  /// Text on the accent colour.
  final Color? accentText;

  /// Body text.
  final Color? text;

  /// Secondary text, such as notes and a file's size.
  final Color? muted;

  /// Borders and the progress track.
  final Color? border;

  /// The pick area's and notices' fill.
  final Color? surface;

  /// Behind the comments and the file rows; none by default.
  final Color? background;

  /// Finished uploads and other good outcomes.
  final Color? success;

  /// Notices that need attention.
  final Color? warning;

  /// Errors and refused files.
  final Color? danger;

  /// The corner radius of the pick area, file rows and media.
  final double? radius;

  /// The theme as the platform views read it.
  Map<String, Object?> toJson() => {
    'accent': _hex(accent),
    'accentText': _hex(accentText),
    'text': _hex(text),
    'muted': _hex(muted),
    'border': _hex(border),
    'surface': _hex(surface),
    'background': _hex(background),
    'success': _hex(success),
    'warning': _hex(warning),
    'danger': _hex(danger),
    'radius': radius,
  }..removeWhere((_, value) => value == null);
}

String? _hex(Color? color) {
  if (color == null) return null;
  final argb = color.toARGB32();
  final rgba = ((argb & 0xFFFFFF) << 8) | (argb >>> 24);
  return '#${rgba.toRadixString(16).padLeft(8, '0')}';
}
