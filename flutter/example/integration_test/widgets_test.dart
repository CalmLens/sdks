// The widgets' native views, on a device: they show, take their content's height and call the app
// back. The tap targets are the platform's own, so a person's taps are covered by the native SDKs' tests.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:calmlens/calmlens.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

final _pixel = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
);

Future<void> show(WidgetTester tester, Widget child, {bool scrolls = true}) => tester.pumpWidget(
  Directionality(
    textDirection: TextDirection.ltr,
    child: scrolls
        ? SingleChildScrollView(child: child)
        : Center(child: SizedBox(width: 320, height: 480, child: child)),
  ),
);

Future<void> until(WidgetTester tester, bool Function() done, String what) async {
  final end = DateTime.now().add(const Duration(seconds: 40));
  while (!done()) {
    if (DateTime.now().isAfter(end)) fail('Waited too long for $what');
    await tester.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  late HttpServer server;
  late String base;
  final requests = <String>[];
  final sent = <String>[];

  setUpAll(() async {
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    base = 'http://127.0.0.1:${server.port}';
    server.listen((request) async {
      requests.add('${request.method} ${request.uri.path}');
      sent.add(await utf8.decodeStream(request));
      final response = request.response;
      if (request.uri.path.contains('/assets/') && request.uri.path.contains('ast_pixel')) {
        response.headers.contentType = ContentType('image', 'png');
        response.add(_pixel);
      } else {
        response.statusCode = 404;
        response.headers.contentType = ContentType.json;
        response.write(
          jsonEncode({
            'error': {'code': 'not-found', 'message': 'Not found'},
          }),
        );
      }
      await response.close();
    });
  });
  tearDownAll(() => server.close(force: true));
  setUp(() {
    requests.clear();
    sent.clear();
  });

  double height<T extends Widget>(WidgetTester tester) => tester.getSize(find.byType(T)).height;

  testWidgets('a widget is as tall as its content, and follows it', (tester) async {
    await show(tester, const CalmLensText(text: 'One line'));
    await until(tester, () => height<CalmLensText>(tester) > 20, 'the first height');
    final short = height<CalmLensText>(tester);
    await show(tester, CalmLensText(text: List.filled(8, 'A line').join('\n')));
    await until(tester, () => height<CalmLensText>(tester) > short + 40, 'the taller height');
  });

  testWidgets('the review queue asks the app for its items', (tester) async {
    final cursors = <String?>[];
    await show(
      tester,
      CalmLensReviewQueue(
        load: (cursor) async {
          cursors.add(cursor);
          return const ReviewQueuePage(
            items: [ReviewQueueItem(id: 'one', type: ReviewQueueItemType.text, text: 'Waiting')],
          );
        },
        onDecide: (item, verdict) async {},
      ),
    );
    await until(tester, () => cursors.isNotEmpty, 'load');
    expect(cursors.first, isNull);
    await until(tester, () => height<CalmLensReviewQueue>(tester) > 150, 'the item');
  });

  testWidgets('an image says when it has loaded, and when it cannot', (tester) async {
    var loaded = 0, failed = 0;
    CalmLensImage image(String id) => CalmLensImage(
      src: '$base/v1/assets/proj_test/$id',
      onLoad: () => loaded++,
      onError: () => failed++,
    );
    await show(tester, image('ast_pixel'), scrolls: false);
    await until(tester, () => loaded > 0, 'onLoad');
    expect(failed, 0);
    await show(tester, image('ast_missing'), scrolls: false);
    await until(tester, () => failed > 0, 'onError');
  });

  testWidgets('comments wait for the app\'s token, and send it', (tester) async {
    final token = Completer<String?>();
    await show(
      tester,
      CalmLensComments(
        projectId: 'proj_test',
        thread: 'article',
        baseUrl: '$base/v1',
        cdnBaseUrl: '$base/v1',
        live: false,
        getToken: () => token.future,
      ),
    );
    await tester.pump(const Duration(seconds: 1));
    expect(requests, isEmpty);
    token.complete('clct_reader');
    await until(
      tester,
      () => sent.any((value) => value.contains('clct_reader')),
      'a request with the token',
    );
    await until(tester, () => height<CalmLensComments>(tester) > 20, 'its height');
  });

  testWidgets('every widget shows its native view', (tester) async {
    final now = DateTime(2026);
    final widgets = <String, Widget>{
      'reviews': CalmLensReviews(
        projectId: 'proj_test',
        thread: 'p',
        baseUrl: '$base/v1',
        live: false,
      ),
      'uploader': CalmLensUploader(uploaderId: 'upl_test', baseUrl: '$base/v1'),
      'composer': CalmLensComposer(attachments: false, onSubmit: (_) async {}),
      'photos': CalmLensPhotoEditor(
        photos: const [EditorPhoto(id: 'a')],
        uploaderId: 'upl_test',
        baseUrl: '$base/v1',
      ),
      'waveform': const CalmLensWaveform(peaks: [0.2, 0.8, 0.4], duration: 10),
      'filmstrip': CalmLensFilmstrip(src: '$base/v1/assets/proj_test/ast_video', duration: 10),
      'cropper': CalmLensCropper(src: '$base/v1/assets/proj_test/ast_pixel'),
      'page strip': CalmLensPageStrip(src: '$base/v1/assets/proj_test/ast_file'),
      'spreadsheet': const CalmLensSpreadsheet(text: '# Sheet "One"\nRow 1: A=1 | B=2'),
    };
    for (final MapEntry(:key, :value) in widgets.entries) {
      await show(tester, KeyedSubtree(key: ValueKey(key), child: value));
      await until(
        tester,
        () => tester.getSize(find.byKey(ValueKey(key))).height > 30,
        '$key to show',
      );
    }
    for (final widget in [
      CalmLensChat(
        items: [ChatItem(id: 'one', text: 'Hello', sentAt: now)],
        onSend: (_) async {},
      ),
      CalmLensAsset(src: '$base/v1/assets/proj_test/ast_pixel'),
      CalmLensVideo(src: '$base/v1/assets/proj_test/ast_video'),
      CalmLensAudio(src: '$base/v1/assets/proj_test/ast_audio'),
      CalmLensMediaPicker(
        projectId: 'proj_test',
        baseUrl: '$base/v1',
        token: 'clct_reader',
        onSelect: (_) {},
      ),
    ]) {
      await show(tester, widget, scrolls: false);
      await tester.pump(const Duration(seconds: 1));
      expect(tester.takeException(), isNull);
    }
  });
}
