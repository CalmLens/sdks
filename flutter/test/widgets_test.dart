// What the widgets tell their native views, and what comes back, with the platform's side answered here.
import 'dart:async';
import 'dart:convert';

import 'package:calmlens/calmlens.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _codec = StandardMethodCodec();

/// The native side of the widget on screen.
class _Native {
  _Native(this._tester) {
    final messenger = _tester.binding.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(SystemChannels.platform_views, (call) async {
      if (call.method != 'create') return null;
      _id = (call.arguments as Map)['id'] as int;
      messenger.setMockMethodCallHandler(MethodChannel('com.calmlens/view_$_id'), (call) async {
        if (call.method == 'update') {
          final update = call.arguments as Map;
          widget = update['widget'] as String;
          options.add(jsonDecode(update['options'] as String) as Map<String, Object?>);
        }
        return null;
      });
      return null;
    });
  }

  final WidgetTester _tester;
  late int _id;
  String? widget;
  final options = <Map<String, Object?>>[];

  Future<Object?> _send(String method, Object? arguments) async {
    final answer = Completer<ByteData?>();
    await _tester.binding.defaultBinaryMessenger.handlePlatformMessage(
      'com.calmlens/view_$_id',
      _codec.encodeMethodCall(MethodCall(method, arguments)),
      answer.complete,
    );
    return _codec.decodeEnvelope((await answer.future)!);
  }

  /// Calls one of the app's callbacks, and returns what it resolved to.
  Future<Object?> call(String name, [Map<String, Object?> payload = const {}]) async =>
      jsonDecode((await _send('call', {'name': name, 'payload': jsonEncode(payload)}))! as String);

  Future<void> resize(double height) => _send('height', height);
}

void main() {
  final onPhones = TargetPlatformVariant.only(TargetPlatform.iOS);

  Future<_Native> show(WidgetTester tester, Widget widget, {_Native? on}) async {
    final native = on ?? _Native(tester);
    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SingleChildScrollView(child: widget),
      ),
    );
    await tester.pumpAndSettle();
    return native;
  }

  CalmLensComments comments({String? token, GetToken? getToken, String? tokenUrl}) =>
      CalmLensComments(
        projectId: 'proj_test',
        thread: 'article',
        token: token,
        getToken: getToken,
        tokenUrl: tokenUrl,
      );

  testWidgets('a view is told its options again only when they change', (tester) async {
    final native = await show(tester, const CalmLensText(text: 'One'));
    expect(native.widget, 'text');
    expect(native.options.single['text'], 'One');
    await show(tester, const CalmLensText(text: 'One'), on: native);
    expect(native.options, hasLength(1));
    await show(tester, const CalmLensText(text: 'Two'), on: native);
    expect(native.options.last['text'], 'Two');
  }, variant: onPhones);

  testWidgets('a widget takes the height of its content', (tester) async {
    final native = await show(tester, const CalmLensText(text: 'One'));
    await native.resize(140);
    await tester.pump();
    expect(tester.getSize(find.byType(CalmLensText)).height, 140);
  }, variant: onPhones);

  testWidgets('a view gets the theme, text and icons of its own platform', (tester) async {
    final native = await show(
      tester,
      CalmLensComposer(
        onSubmit: (_) async {},
        theme: const CalmLensTheme(accent: Color(0x80112233)),
        messages: const {'submit': 'Post'},
        icons: const {
          CalmLensIconName.send: CalmLensIcon(ios: 'paperplane', android: 'ic_send'),
          CalmLensIconName.add: CalmLensIcon(android: 'ic_add'),
        },
      ),
    );
    final options = native.options.single;
    expect(options['theme'], {'accent': '#11223380'});
    expect(options['messages'], {'submit': 'Post'});
    expect(options['icons'], {'send': 'paperplane'});
  }, variant: onPhones);

  testWidgets('a thread waits for the reader\'s token', (tester) async {
    final token = Completer<String?>();
    final native = await show(tester, comments(getToken: () => token.future));
    expect(native.options, isEmpty);
    token.complete('clct_reader');
    await tester.pumpAndSettle();
    expect(native.options.single['token'], 'clct_reader');
  }, variant: onPhones);

  testWidgets('a reader whose token fails sees the thread signed out', (tester) async {
    final native = await show(tester, comments(getToken: () async => throw StateError('offline')));
    expect(native.options.single, isNot(contains('token')));
    expect(native.options.single['thread'], 'article');
  }, variant: onPhones);

  testWidgets('another project\'s thread asks for a token again', (tester) async {
    var asked = 0;
    Future<String?> getToken() async => 'clct_${++asked}';
    final native = await show(tester, comments(getToken: getToken));
    await show(tester, comments(getToken: () => getToken()), on: native);
    expect(asked, 1);
    await show(
      tester,
      CalmLensComments(projectId: 'proj_other', thread: 'article', getToken: getToken),
      on: native,
    );
    expect(asked, 2);
    expect(native.options.last['token'], 'clct_2');
  }, variant: onPhones);

  testWidgets('an endpoint is asked for a token with the widget\'s IDs', (tester) async {
    final requests = <http.Request>[];
    await http.runWithClient(
      () async {
        final native = await show(
          tester,
          const CalmLensUploader(
            uploaderId: 'upl_test',
            projectId: 'proj_test',
            tokenUrl: 'https://app.example/token',
          ),
        );
        expect(await native.call('getToken'), 'clct_uploader');
      },
      () => MockClient((request) async {
        requests.add(request);
        return http.Response('{"token":"clct_uploader"}', 200);
      }),
    );
    expect(requests.single.url, Uri.parse('https://app.example/token'));
    expect(requests.single.method, 'POST');
    expect(jsonDecode(requests.single.body), {'projectId': 'proj_test', 'uploaderId': 'upl_test'});
  }, variant: onPhones);

  testWidgets('a view gets the message of a CalmLensException, and no other', (tester) async {
    Object error = const CalmLensException('You can post again tomorrow');
    final native = await show(tester, CalmLensComposer(onSubmit: (_) async => throw error));
    Future<PlatformException> submit() async {
      try {
        await native.call('onSubmit', {
          'text': 'Hello',
          'assetIds': <String>[],
          'files': <Object>[],
        });
      } on PlatformException catch (error) {
        return error;
      }
      fail('The error was lost');
    }

    expect((await submit()).message, 'You can post again tomorrow');
    expect(tester.takeException(), isNull);
    error = StateError('database password');
    expect((await submit()).message, isNull);
    expect(tester.takeException(), error);
  }, variant: onPhones);

  testWidgets('the review queue hands back the app\'s own item', (tester) async {
    const item = ReviewQueueItem(id: 'one', type: ReviewQueueItemType.text, text: 'Waiting');
    final decided = <(ReviewQueueItem, ReviewQueueVerdict)>[];
    final native = await show(
      tester,
      CalmLensReviewQueue(
        load: (cursor) async => const ReviewQueuePage(items: [item]),
        onDecide: (item, verdict) async => decided.add((item, verdict)),
      ),
    );
    await native.call('load', {'cursor': null});
    await native.call('onDecide', {
      'id': 'one',
      'decision': ReviewQueueDecision.values.last.value,
      'note': 'Spam',
    });
    expect(decided.single.$1, same(item));
    expect(decided.single.$2.decision, ReviewQueueDecision.values.last);
    expect(decided.single.$2.note, 'Spam');
  }, variant: onPhones);

  testWidgets('a waveform trims only for an app that listens', (tester) async {
    final native = await show(tester, const CalmLensWaveform(peaks: [0.2, 0.8]));
    expect(native.options.last['callbacks'], isNot(contains('onRangeChange')));
    final moves = <(TimelineRange, RangeEdge)>[];
    await show(
      tester,
      CalmLensWaveform(
        peaks: const [0.2, 0.8],
        duration: 10,
        range: (start: 1, end: 9),
        onRangeChange: (range, moved) => moves.add((range, moved)),
      ),
      on: native,
    );
    expect(native.options.last['callbacks'], contains('onRangeChange'));
    expect(native.options.last['range'], {'start': 1, 'end': 9});
    await native.call('onRangeChange', {'start': 1, 'end': 7.5, 'moved': 'end'});
    expect(moves, [((start: 1.0, end: 7.5), RangeEdge.end)]);
  }, variant: onPhones);

  testWidgets('a crop comes back as the app gave it, and as a transform', (tester) async {
    final crops = <ImageCrop>[];
    final native = await show(
      tester,
      CalmLensCropper(src: 'https://cdn.example/photo.jpg', onChange: crops.add),
    );
    const sent = {
      'x': 10,
      'y': 20,
      'width': 300,
      'height': 300,
      'rotate': 90,
      'flip': 'h',
      'shape': 'circle',
    };
    await native.call('onChange', sent);
    expect(crops.single.toJson(), sent);
    expect(crops.single.transform, {
      'trim': {'left': 10, 'top': 20, 'width': 300, 'height': 300},
      'rotate': 90,
      'flip': 'h',
      'radius': 'max',
    });
  }, variant: onPhones);

  testWidgets('a page strip says which pages are kept, in order', (tester) async {
    final kept = <List<int>>[];
    final native = await show(
      tester,
      CalmLensPageStrip(src: 'https://cdn.example/file.pdf', onPagesChange: kept.add),
    );
    await native.call('onPagesChange', {
      'pages': [3, 1],
    });
    expect(kept, [
      [3, 1],
    ]);
  }, variant: onPhones);
}
