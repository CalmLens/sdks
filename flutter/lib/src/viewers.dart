import 'package:flutter/widgets.dart';

import 'host.dart';
import 'models.dart';
import 'widget.dart';

/// Shows a text document's content, which scrolls once it's long.
class CalmLensText extends CalmLensWidget {
  /// Shows [text].
  const CalmLensText({required this.text, super.theme, super.icons, super.key});

  /// The document's text.
  final String text;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'text',
    options: {'text': text},
    fitsContent: true,
    drags: ViewDrags.all,
  );
}

/// Shows a spreadsheet's sheets, rows and notes from its extracted text.
class CalmLensSpreadsheet extends CalmLensWidget {
  /// Shows the spreadsheet in [text].
  const CalmLensSpreadsheet({
    required this.text,
    this.pageSize = 100,
    super.messages,
    super.theme,
    super.icons,
    super.key,
  });

  /// The spreadsheet's extracted text.
  final String text;

  /// How many rows a page has.
  final int pageSize;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'spreadsheet',
    options: {'text': text, 'pageSize': pageSize},
    fitsContent: true,
    drags: ViewDrags.all,
  );
}

/// Shows a PDF, a page at a time.
class CalmLensDocument extends CalmLensWidget {
  /// Shows the PDF at [src].
  const CalmLensDocument({
    required this.src,
    this.initialPage = 1,
    super.messages,
    super.theme,
    super.icons,
    super.key,
  });

  /// Where the PDF is.
  final String src;

  /// The page shown first.
  final int initialPage;

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: this,
    name: 'document',
    options: compact({'src': src, 'initialPage': initialPage}),
    fitsContent: true,
    drags: ViewDrags.all,
  );
}
