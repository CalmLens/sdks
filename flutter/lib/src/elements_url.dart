/// Where the web components come from in a Flutter web app. iOS and Android don't use it.
abstract final class CalmLensWeb {
  /// The script that defines the web components. It is the latest release on the CalmLens CDN unless
  /// you serve one yourself. Set it before the first widget shows.
  static String elementsUrl = 'https://cdn.calmlens.com/v1/embed/elements.js';

  /// The web components' stylesheet, from the same release as [elementsUrl].
  static String stylesUrl = 'https://cdn.calmlens.com/v1/embed/elements.css';
}
