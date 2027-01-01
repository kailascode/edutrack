import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import 'edutrack_api.dart';
import 'student_ai_attachments.dart';

const _maxQuestion = 3000;
const _privacyNotice =
    'I understand that Google may review and use questions, uploads and replies '
    'to improve its services. I will send only non-private, non-confidential '
    'study material, never student records, personal information, credentials '
    'or private documents.';

class StudentAIChatScreen extends StatefulWidget {
  const StudentAIChatScreen({super.key});

  @override
  State<StudentAIChatScreen> createState() => _StudentAIChatScreenState();
}

class _StudentAIChatScreenState extends State<StudentAIChatScreen> {
  final _question = TextEditingController();
  final _scroll = ScrollController();
  final _history = <Map<String, String>>[];
  bool _adult = false, _consent = false, _mediaConsent = false;
  bool _busy = false, _picking = false;
  StudyAttachment? _media;
  String? _error;
  Map<String, dynamic>? _quota;

  bool get _ready => _adult && _consent;

  @override
  void dispose() {
    _question.dispose();
    _scroll.dispose();
    _history.clear();
    _media = null;
    super.dispose();
  }

  void _scrollToLatest() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _scroll.hasClients) {
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
      }
    });
  }

  void _clear({bool withdraw = false}) {
    setState(() {
      _question.clear();
      _history.clear();
      _media = null;
      _mediaConsent = false;
      _error = null;
      if (withdraw) {
        _adult = false;
        _consent = false;
      }
    });
  }

  List<Map<String, String>> _compactHistory() {
    final result = <Map<String, String>>[];
    var chars = 0;
    for (var i = _history.length - 2; i >= 0 && result.length < 8; i -= 2) {
      final pair = <Map<String, String>>[];
      for (final turn in [_history[i], _history[i + 1]]) {
        final text = turn['text']!;
        pair.add({
          'role': turn['role']!,
          'text': text.length > _maxQuestion
              ? text.substring(0, _maxQuestion)
              : text,
        });
      }
      final n = pair.fold<int>(0, (sum, turn) => sum + turn['text']!.length);
      if (chars + n > 10000) break;
      chars += n;
      result.insertAll(0, pair);
    }
    return result;
  }

  Future<void> _pickAttachment() async {
    if (_busy || _picking || !_ready) return;
    setState(() {
      _picking = true;
      _media = null;
      _mediaConsent = false;
      _error = null;
    });
    try {
      final files = await FilePicker.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['png','jpg','jpeg','webp','pdf','docx','xlsx'],
      );
      if (files.isEmpty || !mounted) return;
      final file = files.first;
      final size = await file.length();
      if (size == null || size <= 0 || size > aiMaxSourceBytes) {
        throw const FormatException('Choose a non-empty study attachment up to 50 MB.');
      }
      final prepared = await prepareStudyAttachment(name:file.name,length:size,localPath:file.path??'',readBytes:file.readAsBytes);
      if (mounted) setState(() => _media = prepared);
    } catch (error) {
      if (mounted) {
        setState(() {
          _error = error is FormatException
              ? error.message
              : 'Could not read the study attachment.';
        });
      }
    } finally {
      if (mounted) {setState(() => _picking = false); _scrollToLatest();}
    }
  }

  String _messageFor(Object error) {
    final message = error.toString().replaceFirst(RegExp(r'^Exception: '), '');
    if (message.contains('not enabled yet') ||
        message.contains('not configured') ||
        message.contains('Unknown action')) {
      return 'The study assistant is not set up yet. Please contact your admin.';
    }
    return message;
  }

  Future<void> _send() async {
    final message = _question.text.trim();
    if (!_ready || _busy || _picking || message.isEmpty ||
        (_media != null && !_mediaConsent)) {
      return;
    }
    setState(() { _busy = true; _error = null; });
    _scrollToLatest();
    try {
      final result = await EduTrackApi.instance.request(
        'student.ai.chat',
        payload: {
          'message': message,
          'history': _compactHistory(),
          'adultConfirmed': true,
          'studyOnlyConsent': true,
          if (_media != null) ...{
            'media': _media!.payload,
            'mediaConsent': true,
          },
        },
      );
      if (!mounted) return;
      final reply = result['reply'];
      if (reply is! String || reply.trim().isEmpty) {
        throw Exception('No answer was returned. Try another question.');
      }
      setState(() {
        _history.addAll([
          {'role': 'user', 'text': message},
          {'role': 'model', 'text': reply},
        ]);
        if (_history.length > 100) {
          _history.removeRange(0, _history.length - 100);
        }
        _question.clear();
        _media = null;
        _mediaConsent = false;
        if (result['mediaQuota'] is Map) {
          _quota = Map<String, dynamic>.from(result['mediaQuota'] as Map);
        }
        if (result['truncated'] == true) {
          _error = 'The answer was shortened. Ask a follow-up to continue.';
        }
      });
    } catch (error) {
      if (mounted) {
        setState(() {
          _error = _messageFor(error);
          _media = null;
          _mediaConsent = false;
        });
      }
    } finally {
      if (mounted) {setState(() => _busy = false); _scrollToLatest();}
    }
  }

  Widget _bubble(String label, String text, {bool user = false}) {
    final scheme = Theme.of(context).colorScheme;
    return LayoutBuilder(builder: (context, constraints) => Align(
      alignment: user ? Alignment.centerRight : Alignment.centerLeft,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: constraints.maxWidth * (user ? .82 : .96)),
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 7),
          padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 12),
          decoration: BoxDecoration(
            color: user ? scheme.primaryContainer : Colors.white,
            border: user ? null : Border.all(color: const Color(0xFFE6E9F2)),
            borderRadius: BorderRadius.only(
              topLeft: const Radius.circular(20), topRight: const Radius.circular(20),
              bottomLeft: Radius.circular(user ? 20 : 5),
              bottomRight: Radius.circular(user ? 5 : 20),
            ),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(mainAxisSize: MainAxisSize.min, children: [
              if (!user) ...[Icon(Icons.auto_awesome, size: 15, color: scheme.primary), const SizedBox(width: 6)],
              Text(label, style: TextStyle(fontSize: 12, color: scheme.primary, fontWeight: FontWeight.w700)),
            ]),
            const SizedBox(height: 5),
            SelectableText(text, style: const TextStyle(fontSize: 15, height: 1.5)),
          ]),
        ),
      ),
    ));
  }

  Widget _consentScreen(ThemeData theme) => ListView(
    padding: const EdgeInsets.all(20),
    children: [
      const SizedBox(height: 18),
      CircleAvatar(radius: 30, backgroundColor: theme.colorScheme.primaryContainer,
        child: Icon(Icons.auto_awesome, color: theme.colorScheme.primary, size: 30)),
      const SizedBox(height: 14),
      const Text('Your academic assistant', textAlign: TextAlign.center,
        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 21)),
      const SizedBox(height: 10),
      const Text("Ask academic questions using the college's shared free AI quota. Text has no EduTrack daily message cap, but provider limits apply. No Google account is needed.",
        textAlign: TextAlign.center),
      const SizedBox(height: 16),
      Card(child: Column(children: [
        CheckboxListTile(
          key: const Key('student-ai-adult'),
          title: const Text('I am 18 or older.'),
          value: _adult,
          onChanged: (value) => setState(() => _adult = value == true),
          controlAffinity: ListTileControlAffinity.leading,
        ),
        CheckboxListTile(
          key: const Key('student-ai-consent'),
          title: const Text(_privacyNotice),
          value: _consent,
          onChanged: (value) => setState(() => _consent = value == true),
          controlAffinity: ListTileControlAffinity.leading,
        ),
      ])),
    ],
  );

  Widget _attachmentReview() => Card(
    margin: const EdgeInsets.symmetric(vertical: 8),
    child: Padding(padding: const EdgeInsets.all(12), child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(children: [
          const Expanded(child: Text('Review what will be sent to Google', style: TextStyle(fontWeight: FontWeight.bold))),
          IconButton(tooltip: 'Remove attachment', onPressed: _busy ? null : () => setState(() {
            _media = null; _mediaConsent = false;
          }), icon: const Icon(Icons.close)),
        ]),
        if (_media!.isImage) ...[
          const Text('Sanitized PNG preview (up to 512 KiB). The original image and its metadata will not be sent.'),
          const SizedBox(height: 8),
          Image.memory(base64Decode(_media!.content), height: 180, fit: BoxFit.contain),
        ] else ...[
          Text('Extracted text only, up to 12,000 characters. PDF reads at most 30 pages; Excel reads the first visible sheet and up to 200 rows. ${_media!.partial ? "Only part of this document could be included." : ""}'),
          const SizedBox(height: 8),
          SizedBox(height: 150, child: SingleChildScrollView(child: SelectableText(_media!.content))),
        ],
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('This prepared attachment is public educational content and contains no identifiable people, personal information or private material.'),
          value: _mediaConsent,
          onChanged: _busy ? null : (value) => setState(() => _mediaConsent = value == true),
          controlAffinity: ListTileControlAffinity.leading,
        ),
      ],
    )),
  );

  Widget _composer(ThemeData theme) => Material(
    elevation: 4,
    color: Colors.white,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(10, 10, 10, 6),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        if (_media != null)
          Row(children: [
            Icon(Icons.description_outlined, color: theme.colorScheme.primary, size: 17),
            const SizedBox(width: 6),
            Expanded(child: Text(_mediaConsent ? 'Study attachment ready' : 'Review and consent to attachment above', style: theme.textTheme.bodySmall)),
            IconButton(tooltip: 'Remove prepared attachment', onPressed: _busy ? null : () => setState(() {
              _media=null; _mediaConsent=false;
            }), icon: const Icon(Icons.close, size: 18)),
          ]),
        Container(
          decoration: BoxDecoration(color: const Color(0xFFF4F6FA), borderRadius: BorderRadius.circular(24),
            border: Border.all(color: const Color(0xFFE1E5EE))),
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
          child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            IconButton(
              tooltip: 'Attach study file',
              onPressed: _busy || _picking ? null : _pickAttachment,
              icon: _picking ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.attach_file),
            ),
            Expanded(child: TextField(
              key: const Key('student-ai-question'),
              controller: _question,
              enabled: !_busy,
              maxLength: _maxQuestion,
              minLines: 1,
              maxLines: 4,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                hintText: 'Ask a study question…', counterText: '', border: InputBorder.none,
                enabledBorder: InputBorder.none, focusedBorder: InputBorder.none,
                contentPadding: EdgeInsets.symmetric(vertical: 12),
              ),
            )),
            const SizedBox(width: 4),
            FilledButton.icon(
              onPressed: _busy || _picking || _question.text.trim().isEmpty ||
                  (_media != null && !_mediaConsent) ? null : _send,
              icon: const Icon(Icons.arrow_upward_rounded, size: 18),
              label: const Text('Send'),
              style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 12)),
            ),
          ]),
        ),
        const SizedBox(height: 5),
        Text(
          "${_quota == null ? '3 study attachments/day (IST)' : '${_quota!['remaining']} uploads left for ${_quota!['day']}'} · PNG/JPEG/WebP, PDF, DOCX, XLSX · 50 MB max. AI can make mistakes.",
          textAlign: TextAlign.center, style: theme.textTheme.bodySmall?.copyWith(fontSize: 11, color: Colors.blueGrey),
        ),
      ]),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      backgroundColor: const Color(0xFFF6F7FB),
      appBar: AppBar(
        title: const Text('AI Assistant', style: TextStyle(fontWeight: FontWeight.bold)),
        actions: [
          if (_ready) ...[
            IconButton(tooltip: 'Clear chat', onPressed: _busy || _picking ? null : () => _clear(), icon: const Icon(Icons.delete_outline)),
            TextButton(onPressed: _busy || _picking ? null : () => _clear(withdraw: true), child: const Text('Withdraw consent')),
          ],
        ],
      ),
      body: SafeArea(child: Center(child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 720),
        child: !_ready ? _consentScreen(theme) : Column(children: [
          Expanded(child: ListView(
            key: const Key('student-ai-history'),
            controller: _scroll,
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            children: [
              _bubble('EduTrack AI', 'Hi! Ask me to explain a concept, solve a practice problem step by step, or help you revise. AI can make mistakes, so check important answers.'),
              for (final turn in _history)
                _bubble(turn['role'] == 'user' ? 'You' : 'EduTrack AI', turn['text']!, user: turn['role'] == 'user'),
              if (_busy && _question.text.trim().isNotEmpty) ...[
                _bubble('You', _question.text.trim(), user: true),
                const Row(children: [
                  SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
                  SizedBox(width: 10), Text('Thinking…'),
                ]),
              ],
              if (_media != null) _attachmentReview(),
              if (_error != null) Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
              ),
            ],
          )),
          _composer(theme),
        ]),
      ))),
    );
  }
}
