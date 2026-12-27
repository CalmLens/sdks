import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import 'models.dart';
import 'theme.dart';
import 'tokens.dart';

/// What every CalmLens widget takes.
abstract class CalmLensWidget extends StatelessWidget {
  /// Creates a widget.
  const CalmLensWidget({this.messages, this.theme, this.icons, super.key});

  /// Your own text, by message key.
  final Map<String, String>? messages;

  /// The widget's colours.
  final CalmLensTheme? theme;

  /// Your own icons, in place of the widget's.
  final Map<CalmLensIconName, CalmLensIcon>? icons;
}

/// What the widgets that talk to CalmLens for a signed-in person take.
abstract class CalmLensConnectedWidget extends CalmLensWidget {
  /// Creates a widget.
  const CalmLensConnectedWidget({
    this.token,
    this.getToken,
    this.tokenUrl,
    this.baseUrl,
    this.cdnBaseUrl,
    super.messages,
    super.theme,
    super.icons,
    super.key,
  });

  /// A client token (`clct_…`) your server signed.
  final String? token;

  /// Fetches a client token from your server when it's needed, instead of [token].
  final GetToken? getToken;

  /// An endpoint on your server that answers a `POST` with `{"token": …}`, when [token] and
  /// [getToken] aren't given.
  ///
  /// It's sent the `projectId` and `uploaderId` the widget has, as JSON.
  final String? tokenUrl;

  /// The API, `https://api.calmlens.com/v1` by default.
  final String? baseUrl;

  /// The CDN, `https://cdn.calmlens.com/v1` by default.
  final String? cdnBaseUrl;
}

/// What a widget's icons are for.
enum CalmLensIconName {
  /// Starts playing.
  play,

  /// Pauses.
  pause,

  /// A star that isn't given.
  star,

  /// A star that is.
  starFilled,

  /// Adds a reaction.
  react,

  /// Reports a post.
  report,

  /// Opens a menu.
  more,

  /// Attaches a file.
  attach,

  /// Sends a message.
  send,

  /// Adds something.
  add,

  /// Removes something.
  remove,

  /// Marks what's chosen.
  check,

  /// A good outcome.
  success,

  /// Something that needs attention.
  warning,

  /// A failure.
  error,

  /// Takes a photo.
  camera,

  /// A folder, or the files on the device.
  folder,

  /// A picture.
  image,

  /// A video.
  video,

  /// A recording.
  audio,

  /// A document.
  document,

  /// Any other file.
  file,

  /// The page before.
  previousPage,

  /// The page after.
  nextPage,

  /// Captions that are on.
  captions,

  /// Captions that are off.
  captionsOff,

  /// Turns an image.
  rotate,

  /// Mirrors an image.
  mirror,

  /// Zooms in.
  zoomIn,

  /// Zooms out.
  zoomOut,

  /// What something is dragged by.
  grip;

  /// The web component's name for it, or null when it has none.
  String? get _web => switch (this) {
    audio => 'file:audio',
    document => 'file:documents',
    send || captions || captionsOff => null,
    _ => name,
  };
}

/// An icon of your own, shown in the colour of the text around it.
///
/// Each platform draws its own kind. One you leave out keeps the widget's icon there.
@immutable
class CalmLensIcon {
  /// Creates an icon from each platform's name for it.
  const CalmLensIcon({this.ios, this.android, this.web});

  /// An SF Symbol, or an image in your iOS app's asset catalogue.
  final String? ios;

  /// A drawable in your Android app's resources, without its extension.
  final String? android;

  /// SVG path data for a line drawn on a 24×24 canvas.
  final String? web;
}

/// The icons as this platform's views read them.
Map<String, String>? iconsJson(Map<CalmLensIconName, CalmLensIcon>? icons) => icons == null
    ? null
    : {
        for (final MapEntry(key: name, value: icon) in icons.entries)
          if (kIsWeb)
            ?name._web: ?icon.web
          else
            name.name: ?(defaultTargetPlatform == TargetPlatform.iOS ? icon.ios : icon.android),
      };

/// Where a connected widget's tokens come from. Its endpoint is sent [body].
extension WidgetTokens on CalmLensConnectedWidget {
  /// The source.
  TokenSource tokens(Json body) =>
      TokenSource(token: token, getToken: getToken, tokenUrl: tokenUrl, body: body);
}
