import 'package:flutter/widgets.dart';

import 'host.dart';
import 'models.dart';
import 'widget.dart';

/// A dialog where someone says what's wrong with a post, a message or a person.
///
/// It takes no room on the page: it shows over the app while [open] is true.
class CalmLensReportDialog<S extends Object?> extends CalmLensWidget {
  /// Creates a report dialog.
  const CalmLensReportDialog({
    required this.open,
    required this.subject,
    required this.onReport,
    required this.onClose,
    this.reasons,
    this.noteMaxLength = 1000,
    super.messages,
    super.theme,
    super.icons,
    super.key,
  });

  /// Opens and closes the dialog. Each time it opens the form is empty.
  final bool open;

  /// What's being reported, such as an asset's ID. [onReport] gets it back.
  final S subject;

  /// Sends the report through your server. An error keeps the dialog open.
  final Future<void> Function(ReportSubmission<S> report) onReport;

  /// Called however the dialog closes. Set [open] to false here.
  final VoidCallback onClose;

  /// Your own reasons, in place of the usual ones.
  final List<ReportReason>? reasons;

  /// The longest note, in characters.
  final int noteMaxLength;

  @override
  Widget build(BuildContext context) => SizedBox.shrink(
    child: OverflowBox(
      minWidth: 1,
      maxWidth: 1,
      minHeight: 1,
      maxHeight: 1,
      child: CalmLensHost(
        widget: this,
        name: 'report-dialog',
        options: compact({
          'open': open,
          'reasons': reasons?.map((reason) => reason.toJson()).toList(),
          'noteMaxLength': noteMaxLength,
        }),
        callbacks: {
          'onReport': (report) => onReport(
            ReportSubmission(
              reason: report['reason']! as String,
              note: report['note']! as String,
              subject: subject,
            ),
          ),
          'onClose': telling(onClose),
        },
      ),
    ),
  );
}

/// Shows your reviewers one waiting item at a time, and records what they decide.
///
/// It reads and decides through your server, so no API key reaches the device. It's as tall as the
/// item, so put it in something that scrolls, such as a [SingleChildScrollView].
class CalmLensReviewQueue extends CalmLensWidget {
  /// Shows the queue.
  const CalmLensReviewQueue({
    required this.load,
    required this.onDecide,
    this.decisions = ReviewQueueDecision.values,
    this.coverMedia = true,
    this.noteMaxLength = 1499,
    super.messages,
    super.theme,
    super.icons,
    super.key,
  });

  /// Reads waiting items from your server, oldest first. Check there that the caller is a reviewer.
  final Future<ReviewQueuePage> Function(String? cursor) load;

  /// Records a decision through your server. An error keeps the item.
  final Future<void> Function(ReviewQueueItem item, ReviewQueueVerdict verdict) onDecide;

  /// The decisions reviewers can make.
  final List<ReviewQueueDecision> decisions;

  /// Covers pictures and videos until the reviewer chooses to look.
  final bool coverMedia;

  /// The longest note, in characters.
  final int noteMaxLength;

  @override
  Widget build(BuildContext context) => _QueueHost(this);
}

class _QueueHost extends StatefulWidget {
  const _QueueHost(this.queue);

  final CalmLensReviewQueue queue;

  @override
  State<_QueueHost> createState() => _QueueHostState();
}

class _QueueHostState extends State<_QueueHost> {
  // What `load` returned, to hand `onDecide` the app's own item.
  final _items = <String, ReviewQueueItem>{};

  Future<Object?> _load(Json request) async {
    final page = await widget.queue.load(request['cursor'] as String?);
    for (final item in page.items) {
      _items[item.id] = item;
    }
    return page.toJson();
  }

  Future<Object?> _decide(Json verdict) async {
    final item = _items[verdict['id']];
    if (item == null) return null;
    await widget.queue.onDecide(
      item,
      ReviewQueueVerdict(
        decision: ReviewQueueDecision.values.firstWhere(
          (decision) => decision.value == verdict['decision'],
        ),
        note: verdict['note']! as String,
      ),
    );
    _items.remove(item.id);
    return null;
  }

  @override
  Widget build(BuildContext context) => CalmLensHost(
    widget: widget.queue,
    name: 'review-queue',
    options: {
      'decisions': [for (final decision in widget.queue.decisions) decision.value],
      'coverMedia': widget.queue.coverMedia,
      'noteMaxLength': widget.queue.noteMaxLength,
    },
    callbacks: {'load': _load, 'onDecide': _decide},
    fitsContent: true,
    playsVideo: true,
  );
}
