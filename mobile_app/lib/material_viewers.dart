// Match the existing app's MaterialLocalizations until the full app migrates.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import 'edutrack_api.dart';

/// The service returns only the current, authorized class roster for a material.
class MaterialViewerReport {
  final List<MaterialViewer> opened;
  final List<MaterialViewer> notOpened;

  const MaterialViewerReport({required this.opened, required this.notOpened});

  factory MaterialViewerReport.fromResponse(Map<String, dynamic> data) {
    final seenIds = <String>{};

    List<MaterialViewer> readRows(Object? value, {required bool opened}) {
      if (value is! List) {
        throw const FormatException('Missing material viewer roster.');
      }
      return value
          .map((row) {
            if (row is! Map) {
              throw const FormatException('Invalid material viewer row.');
            }
            final id = row['studentId'];
            final name = row['fullName'];
            final rollNumber = row['rollNumber'];
            if (id is! String ||
                id.isEmpty ||
                !seenIds.add(id) ||
                name is! String ||
                name.trim().isEmpty ||
                rollNumber is! String ||
                rollNumber.trim().isEmpty) {
              throw const FormatException('Invalid material viewer identity.');
            }
            DateTime? first;
            DateTime? last;
            if (opened) {
              final firstRaw = row['firstOpenedAt'];
              final lastRaw = row['lastOpenedAt'];
              first = firstRaw is String ? DateTime.tryParse(firstRaw) : null;
              last = lastRaw is String ? DateTime.tryParse(lastRaw) : null;
              if (first == null || last == null || last.isBefore(first)) {
                throw const FormatException(
                  'Invalid material opening timestamps.',
                );
              }
            }
            return MaterialViewer(
              fullName: name,
              rollNumber: rollNumber,
              firstOpenedAt: first,
              lastOpenedAt: last,
            );
          })
          .toList(growable: false);
    }

    return MaterialViewerReport(
      opened: readRows(data['viewers'], opened: true),
      notOpened: readRows(data['notViewed'], opened: false),
    );
  }
}

class MaterialViewer {
  final String fullName;
  final String rollNumber;
  final DateTime? firstOpenedAt;
  final DateTime? lastOpenedAt;

  const MaterialViewer({
    required this.fullName,
    required this.rollNumber,
    this.firstOpenedAt,
    this.lastOpenedAt,
  });
}

/// No viewer records are cached; every dialog reads the authenticated roster.
class MaterialViewersDialog extends StatefulWidget {
  final String materialId;
  final String materialTitle;

  const MaterialViewersDialog({
    super.key,
    required this.materialId,
    required this.materialTitle,
  });

  @override
  State<MaterialViewersDialog> createState() => _MaterialViewersDialogState();
}

class _MaterialViewersDialogState extends State<MaterialViewersDialog> {
  late Future<MaterialViewerReport> _report;

  @override
  void initState() {
    super.initState();
    _report = _load();
  }

  Future<MaterialViewerReport> _load() async {
    final response = await EduTrackApi.instance.request(
      'staff.materials.viewers',
      payload: {'materialId': widget.materialId},
    );
    return MaterialViewerReport.fromResponse(response);
  }

  String _dateTime(DateTime date) {
    final local = date.toLocal();
    final locale = MaterialLocalizations.of(context);
    return '${locale.formatMediumDate(local)}, ${locale.formatTimeOfDay(TimeOfDay.fromDateTime(local), alwaysUse24HourFormat: MediaQuery.alwaysUse24HourFormatOf(context))}';
  }

  Widget _group(
    String title,
    List<MaterialViewer> viewers, {
    required bool opened,
  }) {
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '$title (${viewers.length})',
            style: const TextStyle(fontWeight: FontWeight.bold),
          ),
          if (viewers.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text('None'),
            ),
          for (final viewer in viewers)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    viewer.fullName,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  Text('Roll no: ${viewer.rollNumber}'),
                  if (opened) ...[
                    Text(
                      'First opened: ${_dateTime(viewer.firstOpenedAt!)}',
                      style: const TextStyle(fontSize: 12),
                    ),
                    Text(
                      'Last opened: ${_dateTime(viewer.lastOpenedAt!)}',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Material Viewers'),
      scrollable: true,
      content: SizedBox(
        width: 420,
        child: FutureBuilder<MaterialViewerReport>(
          future: _report,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return const Padding(
                padding: EdgeInsets.symmetric(vertical: 18),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CircularProgressIndicator(),
                    SizedBox(height: 12),
                    Text('Loading viewer roster…'),
                  ],
                ),
              );
            }
            if (snapshot.hasError || !snapshot.hasData) {
              return Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text('Could not load the viewer roster.'),
                  TextButton(
                    onPressed: () {
                      final next = _load();
                      setState(() {
                        _report = next;
                      });
                    },
                    child: const Text('Try again'),
                  ),
                ],
              );
            }
            final report = snapshot.data!;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  widget.materialTitle,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Only current eligible students in this material’s class are listed. Opening or downloading a file may be recorded. An opening does not mean the student read or understood the material. Earlier opens and opens from older app or website versions without tracking cannot be reconstructed. Some openings may be unrecorded if tracking was unavailable.',
                  style: TextStyle(fontSize: 12),
                ),
                _group('Opened', report.opened, opened: true),
                const Divider(),
                _group('No recorded opening', report.notOpened, opened: false),
              ],
            );
          },
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
      ],
    );
  }
}
