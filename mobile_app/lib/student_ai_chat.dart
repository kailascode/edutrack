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
    _history.clear();
    _media = null;
    super.dispose();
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
      if (mounted) setState(() => _picking = false);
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
        if (_history.length > 8) {
          _history.removeRange(0, _history.length - 8);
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
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _bubble(String label, String text, {bool user = false}) {
    final theme = Theme.of(context);
    return Align(
      alignment: user ? Alignment.centerRight : Alignment.centerLeft,
      child: Card(
        color: user ? theme.colorScheme.primaryContainer : Colors.white,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: const TextStyle(fontWeight: FontWeight.bold)),
              const SizedBox(height: 6),
              SelectableText(text),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('AI Assistant', style: TextStyle(fontWeight: FontWeight.bold)),
        actions: [
          if (_ready)
            IconButton(
              tooltip: 'Clear chat',
              onPressed: _busy || _picking ? null : () => _clear(),
              icon: const Icon(Icons.delete_outline),
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Row(
              children: [
                CircleAvatar(
                  backgroundColor: theme.colorScheme.primaryContainer,
                  child: Icon(Icons.auto_awesome, color: theme.colorScheme.primary),
                ),
                const SizedBox(width: 12),
                const Expanded(
                  child: Text('Your academic assistant', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 17)),
                ),
              ],
            ),
            const SizedBox(height: 12),
            const Text(
              'Ask academic questions using the college’s shared free AI quota. '
              'Text has no EduTrack daily message cap, but provider limits apply. '
              'No Google account is needed.',
            ),
            const SizedBox(height: 12),
            if (!_ready) ...[
              Card(
                child: Column(
                  children: [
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
                  ],
                ),
              ),
            ] else ...[
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: _busy || _picking ? null : () => _clear(withdraw: true),
                  child: const Text('Withdraw consent'),
                ),
              ),
              _bubble('EduTrack AI', 'Hi! Ask me to explain a concept, solve a practice problem step by step, or help you revise. AI can make mistakes, so check important answers.'),
              for (final turn in _history)
                _bubble(turn['role'] == 'user' ? 'You' : 'EduTrack AI',
                    turn['text']!, user: turn['role'] == 'user'),
              if (_busy) const LinearProgressIndicator(),
              const SizedBox(height: 12),
              TextField(
                key: const Key('student-ai-question'),
                controller: _question,
                enabled: !_busy,
                maxLength: _maxQuestion,
                minLines: 2,
                maxLines: 4,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  labelText: 'Your study question',
                  hintText: 'Ask a question…',
                ),
              ),
              Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: _busy || _picking ? null : _pickAttachment,
                    icon: const Icon(Icons.attach_file),
                    label: Text(_picking ? 'Preparing…' : 'Attach study file'),
                  ),
                  if (_media != null)
                    TextButton.icon(
                      onPressed: _busy ? null : () => setState(() {
                        _media = null;
                        _mediaConsent = false;
                      }),
                      icon: const Icon(Icons.close),
                      label: const Text('Remove attachment'),
                    ),
                ],
              ),
              Text(
                '${_quota == null ? '3 study attachments per day (IST)' : '${_quota!['remaining']} uploads left for ${_quota!['day']}'}'
                '. Choose PNG/JPEG/WebP, PDF, DOCX or XLSX, up to 50 MB. The original stays on this device.',
                style: theme.textTheme.bodySmall,
              ),
              if (_media != null) ...[
                const SizedBox(height: 8),
                Card(child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Text('Review what will be sent to Google', style: TextStyle(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  if (_media!.isImage) ...[
                    const Text('Sanitized PNG preview (up to 512 KiB). The original image and its metadata will not be sent.'),
                    const SizedBox(height: 8),
                    Image.memory(base64Decode(_media!.content), height: 180, fit: BoxFit.contain),
                  ] else ...[
                    Text('Extracted text only, up to 12,000 characters. PDF reads at most 30 pages; Excel reads the first visible sheet and up to 200 rows. ${_media!.partial ? "Only part of this document could be included." : ""}'),
                    const SizedBox(height: 8),
                    SizedBox(height: 180, child: SingleChildScrollView(child: SelectableText(_media!.content))),
                  ],
                ]))),
              ],
              if (_media != null)
                CheckboxListTile(
                  title: const Text('This prepared attachment is public educational content and contains no identifiable people, personal information or private material.'),
                  value: _mediaConsent,
                  onChanged: _busy ? null : (value) => setState(() => _mediaConsent = value == true),
                  controlAffinity: ListTileControlAffinity.leading,
                ),
              const SizedBox(height: 12),
              Align(
                alignment: Alignment.centerRight,
                child: FilledButton.icon(
                  onPressed: _busy || _picking || _question.text.trim().isEmpty ||
                      (_media != null && !_mediaConsent) ? null : _send,
                  icon: const Icon(Icons.send),
                  label: const Text('Send'),
                ),
              ),
            ],
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
              ),
          ],
        ),
      ),
    );
  }
}
