import 'dart:async';
import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:web/web.dart' as web;

import 'elements_url.dart';
import 'host.dart';
import 'models.dart';

/// The web component.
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

  /// Which drags go to the view. The browser decides on the web.
  final ViewDrags drags;

  /// Whether it can show a video.
  final bool playsVideo;

  /// Called with the view once it's on screen, and with null once it's gone.
  final void Function(ViewLink? link) onLink;

  @override
  State<PlatformHostView> createState() => _PlatformHostViewState();
}

class _PlatformHostViewState extends State<PlatformHostView> {
  _ElementLink? _link;

  void _created(Object element) {
    _load();
    _link?.close();
    _link = _ElementLink(element as web.HTMLElement, () => widget.owner);
    // Flutter makes the element while it builds, when nothing may change yet.
    scheduleMicrotask(() {
      if (mounted) widget.onLink(_link);
    });
  }

  @override
  void dispose() {
    _link?.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      HtmlElementView.fromTagName(tagName: 'div', onElementCreated: _created);
}

bool _loaded = false;

/// Adds the web components' script and stylesheet to the page, once.
void _load() {
  if (_loaded) return;
  _loaded = true;
  final head = web.document.head!;
  head.append(
    web.HTMLLinkElement()
      ..rel = 'stylesheet'
      ..href = CalmLensWeb.stylesUrl,
  );
  // An image fills the space its widget has in the app.
  head.append(
    web.HTMLStyleElement()
      ..textContent =
          '[data-calmlens-fit] img { width: 100%; height: 100%; object-fit: contain }'
          '[data-calmlens-fit="fill"] img { object-fit: cover }',
  );
  // A page that defines the components itself, such as from its own bundle, keeps them.
  if (web.window.customElements.has('calmlens-asset')) return;
  head.append(
    web.HTMLScriptElement()
      ..type = 'module'
      ..src = CalmLensWeb.elementsUrl,
  );
}

extension on web.CustomElementRegistry {
  bool has(String name) => get(name) != null;
}

/// The component's name for an option.
String _property(String widget, String option) => switch (option) {
  'title' => 'pageTitle',
  'alt' when widget == 'video' || widget == 'audio' => 'label',
  _ => option,
};

/// The theme's settings as the components' stylesheet reads them.
const _variables = {
  'accent': '--calmlens-primary',
  'accentText': '--calmlens-primary-text',
  'text': '--calmlens-theme-text',
  'muted': '--calmlens-muted',
  'border': '--calmlens-border',
  'surface': '--calmlens-surface',
  'background': '--calmlens-background',
  'success': '--calmlens-success',
  'warning': '--calmlens-warning',
  'danger': '--calmlens-danger',
};

const _themed = {
  'waveform',
  'filmstrip',
  'cropper',
  'page-strip',
  'uploader',
  'media-picker',
  'composer',
  'chat',
  'report-dialog',
  'photo-editor',
  'review-queue',
};

/// Options only the iOS and Android views take.
const _nativeOnly = {'sources', 'theme', 'callbacks', 'contentMode'};

class _ElementLink extends ViewLink {
  _ElementLink(this._root, this._owner);

  final web.HTMLElement _root;
  final ViewOwner Function() _owner;
  web.HTMLElement? _element;
  web.ResizeObserver? _observer;
  final _set = <String, String>{};
  Set<String>? _given;

  JSObject get _target => _element! as JSObject;

  void _start() {
    final name = _owner().widgetName;
    final element = web.document.createElement('calmlens-$name') as web.HTMLElement;
    _element = element;
    element.style.display = 'block';
    _root.style.width = '100%';
    if (name == 'image') {
      element.style.height = '100%';
    } else if (const {'asset', 'video', 'audio', 'chat', 'media-picker'}.contains(name)) {
      element.style
        ..height = '100%'
        ..overflow = 'auto';
    }
    if (const {'text', 'spreadsheet', 'document'}.contains(name)) {
      // As tall as its content, not as the space it's given.
      element.style.height = 'auto';
      // The components read an asset from the API; these have its content already.
      _target['asset'] = {
        'id': 'viewer',
        'projectId': '',
        'type': name == 'text' ? 'plaintext-document' : 'multimedia-document',
        'name': '',
        'availability': 'available',
        'altText': null,
        'content': name == 'document'
            ? {
                'rendered': {'kind': 'pdf'},
              }
            : <String, Object?>{},
      }.jsify();
      if (name != 'document') element.setAttribute('src', '#');
    }
  }

  /// Hands the component's events and callbacks to the app.
  ///
  /// It runs again whenever the app gives other callbacks.
  void _listen(Set<String> given) {
    final name = _owner().widgetName;
    final first = _given == null;
    _given = given;
    Future<Object?> call(String callback, [Json payload = const {}]) =>
        _owner().call(callback, payload);
    void on(String event, String callback, [Json Function(JSAny? detail)? read]) {
      if (!first) return;
      _element!.addEventListener(
        'calmlens-$event',
        ((web.CustomEvent event) {
          if (!_given!.contains(callback)) return;
          unawaited(call(callback, read?.call(event.detail) ?? const {}));
        }).toJS,
      );
    }

    void offer(String property, String callback, JSFunction function) {
      if (given.contains(callback)) {
        _target[property] = function;
      } else if (!first) {
        _clear(property);
      }
    }

    JSPromise<JSAny?> answer(String callback, [Json payload = const {}]) =>
        _promise(call(callback, payload));

    offer('getToken', 'getToken', (() => answer('getToken')).toJS);
    switch (name) {
      case 'comments':
        on('comment-posted', 'onCommentPosted', _read);
      case 'reviews':
        on('review-posted', 'onReviewPosted', _read);
      case 'uploader':
        on('uploaded', 'onUploaded', _upload);
        on('rejected', 'onRejected', _upload);
        on('failed', 'onFailed', _upload);
      case 'media-picker':
        on('select', 'onSelect', (assets) => {'assets': _json(assets)});
        on('selection-change', 'onSelectionChange', (assets) => {'assets': _json(assets)});
        on('cancel', 'onCancel');
        _target['cancelable'] = given.contains('onCancel').toJS;
      case 'composer':
        offer(
          'onSubmit',
          'onSubmit',
          ((JSObject submission) => answer('onSubmit', _submission(submission))).toJS,
        );
        on('cancel', 'onCancel');
        _target['cancelable'] = given.contains('onCancel').toJS;
      case 'asset':
        offer('onExpired', 'onExpired', (() => answer('onExpired')).toJS);
      case 'image':
        on('load', 'onLoad');
        on('error', 'onError');
      case 'chat':
        offer(
          'onSend',
          'onSend',
          ((JSObject message) => answer('onSend', _submission(message))).toJS,
        );
        for (final callback in const ['onRetry', 'onReveal', 'onReport']) {
          offer(callback, callback, ((JSObject item) => answer(callback, _id(item))).toJS);
        }
        offer(
          'onReact',
          'onReact',
          ((JSObject item, JSString? emoji) => answer('onReact', {
            ..._id(item),
            'emoji': emoji?.toDart,
          })).toJS,
        );
        offer('onLoadOlder', 'onLoadOlder', (() => answer('onLoadOlder')).toJS);
        offer('onTyping', 'onTyping', (() => answer('onTyping')).toJS);
      case 'report-dialog':
        offer(
          'onReport',
          'onReport',
          ((JSObject report) => answer('onReport', {
            'reason': _text(report, 'reason'),
            'note': _text(report, 'note') ?? '',
          })).toJS,
        );
        offer('onClose', 'onClose', (() => answer('onClose')).toJS);
      case 'waveform' || 'filmstrip':
        offer(
          'onSeek',
          'onSeek',
          ((JSNumber seconds) => answer('onSeek', {'seconds': seconds.toDartDouble})).toJS,
        );
        offer(
          'onPlayingChange',
          'onPlayingChange',
          ((JSBoolean playing) => answer('onPlayingChange', {'playing': playing.toDart})).toJS,
        );
        offer(
          'onRangeChange',
          'onRangeChange',
          ((JSObject range, JSString moved) => answer('onRangeChange', {
            ..._read(range),
            'moved': moved.toDart,
          })).toJS,
        );
      case 'cropper':
        offer('onChange', 'onChange', ((JSObject crop) => answer('onChange', _read(crop))).toJS);
      case 'page-strip':
        offer(
          'onPagesChange',
          'onPagesChange',
          ((JSAny pages) => answer('onPagesChange', {'pages': _json(pages)})).toJS,
        );
        offer(
          'onSelect',
          'onSelect',
          ((JSNumber page) => answer('onSelect', {'page': page.toDartInt})).toJS,
        );
      case 'photo-editor':
        offer('onAdd', 'onAdd', ((JSObject upload) => answer('onAdd', _upload(upload))).toJS);
        offer('onRemove', 'onRemove', ((JSObject photo) => answer('onRemove', _id(photo))).toJS);
        offer(
          'onReorder',
          'onReorder',
          ((JSAny ids) => answer('onReorder', {'ids': _json(ids)})).toJS,
        );
      case 'review-queue':
        offer(
          'load',
          'load',
          ((JSString? cursor) => answer('load', {'cursor': cursor?.toDart})).toJS,
        );
        offer(
          'onDecide',
          'onDecide',
          ((JSObject item, JSObject verdict) => answer('onDecide', {
            ..._id(item),
            'decision': _text(verdict, 'decision'),
            'note': _text(verdict, 'note') ?? '',
          })).toJS,
        );
    }
  }

  @override
  void update() {
    final options = _owner().options;
    final starting = _element == null;
    if (starting) _start();
    final given = {for (final name in options['callbacks']! as List<Object?>) name! as String};
    if (!setEquals(given, _given)) _listen(given);
    final wanted = <String, Object?>{};
    for (final MapEntry(:key, :value) in options.entries) {
      if (_nativeOnly.contains(key)) continue;
      wanted[_property(_owner().widgetName, key)] = switch (key) {
        'accept' => (value! as List<Object?>).join(','),
        'composer' => _composer(value! as Json),
        _ => value,
      };
    }
    final theme = options['theme'] as Json?;
    if (_themed.contains(_owner().widgetName) && theme != null) wanted['theme'] = _siteTheme(theme);
    _style(theme ?? const {});
    if (options['contentMode'] case final String mode) {
      _element!.setAttribute('data-calmlens-fit', mode);
    }
    for (final name in {..._set.keys, ...wanted.keys}) {
      final value = wanted[name];
      final written = jsonEncode(value);
      if (_set[name] == written) continue;
      _set[name] = written;
      if (value == null) {
        _clear(name);
      } else {
        _target[name] = name == 'composer' ? _withToken(value as Json) : value.jsify();
      }
    }
    if (!starting) return;
    _root.append(_element!);
    _observer = web.ResizeObserver(
      ((JSArray<web.ResizeObserverEntry> _, web.ResizeObserver _) {
        _owner().resized(_element!.getBoundingClientRect().height.ceilToDouble());
      }).toJS,
    )..observe(_element!);
  }

  /// Leaving the value out sets `undefined`, which the components read as not given.
  void _clear(String property) => globalContext
      .getProperty<JSObject>('Reflect'.toJS)
      .callMethod<JSAny?>('set'.toJS, _target, property.toJS);

  Json _composer(Json composer) => {
    ...composer,
    if (composer['accept'] case final List<Object?> accept) 'accept': accept.join(','),
  };

  /// The chat's message box, which fetches its own tokens.
  JSObject _withToken(Json composer) {
    final options = composer.jsify()! as JSObject;
    final callbacks = _owner().options['callbacks']! as List<Object?>;
    if (callbacks.contains('getToken')) {
      options['getToken'] = (() => _promise(_owner().call('getToken', const {}))).toJS;
    }
    return options;
  }

  void _style(Json theme) {
    // The stylesheet's own values are on the component, so they win over any around it.
    final style = _element!.style;
    for (final MapEntry(key: name, value: variable) in _variables.entries) {
      if (theme[name] case final String color) {
        style.setProperty(variable, color);
      } else {
        style.removeProperty(variable);
      }
    }
    if (theme['radius'] case final num radius) {
      style.setProperty('--calmlens-radius', '${radius}px');
    } else {
      style.removeProperty('--calmlens-radius');
    }
  }

  void close() {
    _observer?.disconnect();
    _element?.remove();
  }
}

Json _siteTheme(Json theme) {
  // These take no transparency: `#rrggbb` of the theme's `#rrggbbaa`.
  String? solid(String name) => (theme[name] as String?)?.substring(0, 7);
  final colors = {'primary': solid('accent'), 'surface': solid('surface')};
  return {
    'colorScheme': 'auto',
    'light': colors,
    'dark': colors,
    'radius': theme['radius'],
    'fontFamily': null,
  };
}

/// A promise for what a callback resolves to. Its error has the app's message, or none.
JSPromise<JSAny?> _promise(Future<Object?> answer) => JSPromise(
  ((JSFunction resolve, JSFunction reject) {
    answer.then(
      (value) => resolve.callAsFunction(null, value.jsify()),
      onError: (Object error, StackTrace stack) {
        if (error is! CalmLensException) {
          FlutterError.reportError(
            FlutterErrorDetails(exception: error, stack: stack, library: 'calmlens'),
          );
        }
        reject.callAsFunction(null, _error(error is CalmLensException ? error.message : ''));
      },
    );
  }).toJS,
);

JSObject _error(String message) =>
    globalContext.getProperty<JSFunction>('Error'.toJS).callAsConstructor(message.toJS);

String? _text(JSObject object, String name) => object.getProperty<JSString?>(name.toJS)?.toDart;

Json _id(JSObject object) => {'id': _text(object, 'id')};

/// What the component gave, as JSON values.
Object? _json(JSAny? value) => jsonDecode(
  globalContext
      .getProperty<JSObject>('JSON'.toJS)
      .callMethod<JSString>('stringify'.toJS, value)
      .toDart,
);

Json _read(JSAny? detail) => _json(detail)! as Json;

Json _file(JSObject file) => {
  'name': _text(file, 'name') ?? '',
  'contentType': switch (_text(file, 'type')) {
    final type? when type.isNotEmpty => type,
    _ => 'application/octet-stream',
  },
};

Json _upload(JSAny? detail) {
  final item = detail! as JSObject;
  return {
    ..._file(item.getProperty<JSObject>('file'.toJS)),
    'assetId': _text(item, 'assetId'),
    'decision': _text(item, 'status'),
    'unmetFaceRequirement': _text(item, 'unmetRequirement')?.replaceFirst('face-detection/', ''),
    'errorCode': _text(item, 'errorCode'),
  };
}

Json _submission(JSObject submission) => {
  'text': _text(submission, 'text') ?? '',
  'assetIds': [
    for (final attachment
        in submission.getProperty<JSArray<JSObject>?>('attachments'.toJS)?.toDart ??
            const <JSObject>[])
      ?_text(attachment, 'assetId'),
  ],
  'files': [
    for (final file
        in submission.getProperty<JSArray<JSObject>?>('files'.toJS)?.toDart ?? const <JSObject>[])
      _file(file),
  ],
};
