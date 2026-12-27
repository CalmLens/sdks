import 'package:calmlens/calmlens.dart';
import 'package:material_ui/material_ui.dart';

const projectId = String.fromEnvironment('CALMLENS_PROJECT_ID');
const uploaderId = String.fromEnvironment('CALMLENS_UPLOADER_ID');
const assetUrl = String.fromEnvironment('CALMLENS_ASSET_URL');
const _tokenUrl = String.fromEnvironment('CALMLENS_TOKEN_URL');
const tokenUrl = _tokenUrl == '' ? null : _tokenUrl;

void main() => runApp(const ExampleApp());

class ExampleApp extends StatelessWidget {
  const ExampleApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'CalmLens',
    theme: ThemeData(colorSchemeSeed: const Color(0xFF3B5BDB)),
    darkTheme: ThemeData(colorSchemeSeed: const Color(0xFF3B5BDB), brightness: Brightness.dark),
    home: const WidgetList(),
  );
}

/// A widget's screen, and what it needs from your project.
typedef Screen = ({String title, String needs, Widget Function() build});

/// Lets a widget as tall as its content scroll.
Widget page(Widget child) => SingleChildScrollView(padding: const EdgeInsets.all(16), child: child);

final screens = <Screen>[
  (
    title: 'Comments',
    needs: projectId,
    build: () => page(
      const CalmLensComments(projectId: projectId, thread: 'flutter-example', tokenUrl: tokenUrl),
    ),
  ),
  (
    title: 'Reviews',
    needs: projectId,
    build: () => page(
      const CalmLensReviews(projectId: projectId, thread: 'flutter-example', tokenUrl: tokenUrl),
    ),
  ),
  (
    title: 'Uploader',
    needs: uploaderId,
    build: () =>
        page(const CalmLensUploader(uploaderId: uploaderId, tokenUrl: tokenUrl, multiple: true)),
  ),
  (
    title: 'Media picker',
    needs: projectId,
    build: () =>
        CalmLensMediaPicker(projectId: projectId, tokenUrl: tokenUrl, onSelect: (assets) {}),
  ),
  (
    title: 'Composer',
    needs: ' ',
    build: () => page(CalmLensComposer(attachments: false, onSubmit: (submission) async {})),
  ),
  (title: 'Asset', needs: assetUrl, build: () => const CalmLensAsset(src: assetUrl)),
  (title: 'Image', needs: assetUrl, build: () => const CalmLensImage(src: assetUrl)),
  (title: 'Video', needs: assetUrl, build: () => const CalmLensVideo(src: assetUrl)),
  (title: 'Audio', needs: assetUrl, build: () => const CalmLensAudio(src: assetUrl)),
  (
    title: 'Text',
    needs: ' ',
    build: () => page(const CalmLensText(text: 'A text document, as CalmLens reads it.')),
  ),
  (
    title: 'Spreadsheet',
    needs: ' ',
    build: () => page(
      const CalmLensSpreadsheet(
        text: '# Sheet "Prices"\nRow 1: A=Item | B=Price\nRow 2: A=Tea | B=3.20',
      ),
    ),
  ),
  (title: 'Document', needs: assetUrl, build: () => page(const CalmLensDocument(src: assetUrl))),
  (title: 'Waveform', needs: ' ', build: () => page(const WaveformScreen())),
  (
    title: 'Filmstrip',
    needs: assetUrl,
    build: () => page(const CalmLensFilmstrip(src: assetUrl, duration: 30)),
  ),
  (title: 'Cropper', needs: assetUrl, build: () => page(const CropScreen())),
  (
    title: 'Page strip',
    needs: assetUrl,
    build: () => page(CalmLensPageStrip(src: assetUrl, onPagesChange: (pages) {})),
  ),
  (title: 'Chat', needs: ' ', build: () => const ChatScreen()),
  (title: 'Report dialog', needs: ' ', build: () => const ReportScreen()),
  (title: 'Photo editor', needs: ' ', build: () => const PhotosScreen()),
  (title: 'Review queue', needs: ' ', build: () => page(const QueueScreen())),
];

class WidgetList extends StatelessWidget {
  const WidgetList({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('CalmLens')),
    body: ListView(
      children: [
        for (final screen in screens)
          ListTile(
            title: Text(screen.title),
            subtitle: screen.needs == '' ? const Text('Needs a project: see the README') : null,
            enabled: screen.needs != '',
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => Scaffold(
                  appBar: AppBar(title: Text(screen.title)),
                  body: SafeArea(child: screen.build()),
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

/// A clip to trim. Your own player would move with it.
class WaveformScreen extends StatefulWidget {
  const WaveformScreen({super.key});

  @override
  State<WaveformScreen> createState() => _WaveformScreenState();
}

class _WaveformScreenState extends State<WaveformScreen> {
  TimelineRange _range = (start: 5, end: 25);
  double _time = 5;
  bool _playing = false;

  @override
  Widget build(BuildContext context) => CalmLensWaveform(
    peaks: [for (var bar = 0; bar < 120; bar++) 0.2 + (bar * 37 % 80) / 100],
    currentTime: _time,
    duration: 30,
    playing: _playing,
    range: _range,
    onSeek: (seconds) => setState(() => _time = seconds),
    onPlayingChange: (playing) => setState(() => _playing = playing),
    onRangeChange: (range, moved) => setState(() => _range = range),
  );
}

/// An image, and what the CDN delivers of it once it's cropped.
class CropScreen extends StatefulWidget {
  const CropScreen({super.key});

  @override
  State<CropScreen> createState() => _CropScreenState();
}

class _CropScreenState extends State<CropScreen> {
  ImageCrop? _crop;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      CalmLensCropper(
        src: assetUrl,
        shapes: CropShape.values,
        onChange: (crop) => setState(() => _crop = crop),
      ),
      if (_crop case final crop?)
        SizedBox(
          height: 240,
          child: CalmLensImage(src: assetUrl, transform: crop.transform),
        ),
    ],
  );
}

/// A chat that keeps its messages in memory, in place of your chat service.
class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key});

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _items = [
    ChatItem(
      id: '1',
      author: const ChatAuthor(name: 'Sam'),
      text: 'Is the bike still for sale?',
      sentAt: DateTime.now().subtract(const Duration(minutes: 5)),
    ),
    ChatItem(
      id: '2',
      author: const ChatAuthor(name: 'Sam'),
      covered: true,
      sentAt: DateTime.now().subtract(const Duration(minutes: 4)),
    ),
  ];

  @override
  Widget build(BuildContext context) => CalmLensChat(
    items: _items,
    label: 'Chat with Sam',
    onSend: (message) async => setState(
      () => _items.add(
        ChatItem(
          id: '${_items.length + 1}',
          mine: true,
          text: message.text,
          sentAt: DateTime.now(),
        ),
      ),
    ),
    onReveal: (item) async => const ChatRevealed(text: 'I can collect it tonight.'),
  );
}

class ReportScreen extends StatefulWidget {
  const ReportScreen({super.key});

  @override
  State<ReportScreen> createState() => _ReportScreenState();
}

class _ReportScreenState extends State<ReportScreen> {
  bool _open = false;
  String? _reported;

  @override
  Widget build(BuildContext context) => Column(
    mainAxisAlignment: MainAxisAlignment.center,
    children: [
      if (_reported case final reason?) Text('Reported for: $reason'),
      Center(
        child: FilledButton(
          onPressed: () => setState(() => _open = true),
          child: const Text('Report this post'),
        ),
      ),
      CalmLensReportDialog(
        open: _open,
        subject: 'post-1',
        onReport: (report) async => setState(() => _reported = report.reason),
        onClose: () => setState(() => _open = false),
      ),
    ],
  );
}

class PhotosScreen extends StatefulWidget {
  const PhotosScreen({super.key});

  @override
  State<PhotosScreen> createState() => _PhotosScreenState();
}

class _PhotosScreenState extends State<PhotosScreen> {
  var _photos = const [EditorPhoto(id: 'first'), EditorPhoto(id: 'second')];

  @override
  Widget build(BuildContext context) => page(
    CalmLensPhotoEditor(
      photos: _photos,
      uploaderId: uploaderId == '' ? 'upl_example' : uploaderId,
      tokenUrl: tokenUrl,
      onRemove: (photo) async =>
          setState(() => _photos = _photos.where((kept) => kept != photo).toList()),
      onReorder: (ids) async => setState(
        () => _photos = [for (final id in ids) _photos.firstWhere((photo) => photo.id == id)],
      ),
      onAdd: (upload) async =>
          setState(() => _photos = [..._photos, EditorPhoto(id: upload.assetId)]),
    ),
  );
}

class QueueScreen extends StatefulWidget {
  const QueueScreen({super.key});

  @override
  State<QueueScreen> createState() => _QueueScreenState();
}

class _QueueScreenState extends State<QueueScreen> {
  final _waiting = [
    const ReviewQueueItem(
      id: 'one',
      type: ReviewQueueItemType.text,
      text: 'Message me for cheap tickets',
      author: 'Alex',
      reason: 'reported',
      reportNote: 'Looks like a scam',
    ),
    const ReviewQueueItem(
      id: 'two',
      type: ReviewQueueItemType.text,
      text: 'Meet at the usual place',
      author: 'Robin',
      reason: 'uncertain',
    ),
  ];

  @override
  Widget build(BuildContext context) => CalmLensReviewQueue(
    load: (cursor) async => ReviewQueuePage(items: List.of(_waiting)),
    onDecide: (item, verdict) async => _waiting.remove(item),
  );
}
