import 'dart:async';
import 'phone_push.dart';
import 'dart:convert';
import 'dart:typed_data';
import 'dart:math';
import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';

import 'package:appwrite/appwrite.dart';
import 'package:appwrite/enums.dart' as enums;

class PrivateAttachment {
  final String fileName, mimeType;
  final Uint8List bytes;
  const PrivateAttachment(this.fileName, this.mimeType, this.bytes);
}

class EduTrackRequestException implements Exception {
  final String code;
  final String message;

  const EduTrackRequestException(this.code, this.message);

  @override
  String toString() => 'Exception: $message';
}

class EduTrackApi {
  EduTrackApi._() {
    client
      ..setEndpoint(
        const String.fromEnvironment(
          'APPWRITE_ENDPOINT',
          defaultValue: 'https://sgp.cloud.appwrite.io/v1',
        ),
      )
      ..setProject(
        const String.fromEnvironment(
          'APPWRITE_PROJECT_ID',
          defaultValue: '6b22c4390011a2c63041',
        ),
      );
  }

  static final EduTrackApi instance = EduTrackApi._();
  static final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();
  Future<void>? _mutationPromptTail;
  String? _boundAuthUserId, _boundSessionId;
  int _sessionGeneration=0;
  static const _sessionChanged=EduTrackRequestException("SESSION_ACCOUNT_CHANGED","Your signed-in account changed. Please sign in again.");

  final Client client = Client();
  late final Account account = Account(client);
  late final PhonePushController phonePush = PhonePushController(client,request:(action,payload)=>request(action,payload:payload));
  late final Functions functions = Functions(client);

  Future<Map<String, dynamic>> _execute(
    String action, {
    Map<String, dynamic> payload = const {},
    bool authenticated = false,
    String? expectedAuthUserId,
    int? expectedGeneration,
  }) async {
    final expected=expectedAuthUserId??_boundAuthUserId;
    final generation=expectedGeneration??_sessionGeneration;
    if(authenticated){
      if(expected==null||generation!=_sessionGeneration||expected!=_boundAuthUserId)throw _sessionChanged;
      final actual=await account.get();
      if(actual.$id!=expected||generation!=_sessionGeneration||expected!=_boundAuthUserId)throw _sessionChanged;
    }
    final execution = await functions.createExecution(
      functionId: 'edutrack-api',
      body: jsonEncode({'action': action, ...payload, if(authenticated) 'expectedAuthUserId':expected}),
      xasync: false,
      path: '/',
      method: enums.ExecutionMethod.pOST,
      headers: const {},
    );

    if(authenticated&&(generation!=_sessionGeneration||expected!=_boundAuthUserId))throw _sessionChanged;
    Map<String, dynamic> response;
    try {
      response = Map<String, dynamic>.from(
        jsonDecode(execution.responseBody) as Map,
      );
    } catch (_) {
      throw Exception('EduTrack returned an unreadable response.');
    }

    if (execution.responseStatusCode >= 400 || response['ok'] != true) {
      throw EduTrackRequestException(
        response['code']?.toString() ?? 'REQUEST_FAILED',
        response['error']?.toString() ?? 'EduTrack could not complete the request.',
      );
    }
    return Map<String, dynamic>.from(response['data'] as Map? ?? const {});
  }

  // Test fixture override is active only with debug assertions, never in release.
  static Future<Map<String,dynamic>> Function(String,Map<String,dynamic>)? debugRequestOverride;
  Future<Map<String, dynamic>> request(String action, {Map<String, dynamic> payload = const {}}) {
    Future<Map<String,dynamic>> Function(String,Map<String,dynamic>)? testOverride;
    assert(() { testOverride = debugRequestOverride; return true; }());
    final expected=_boundAuthUserId, generation=_sessionGeneration;
    return requestWithMutationConfirmation(
      payload: payload,
      send: (body) => testOverride != null
          ? testOverride!(action,body)
          : _execute(action, payload: body, authenticated: true,expectedAuthUserId:expected,expectedGeneration:generation),
      promptPassword: _requestMutationPassword,
    );
  }

  // The same request may be retried only after the server confirms the password
  // is missing and no protected mutation occurred. Invalid passwords are not retried.
  static Future<Map<String, dynamic>> requestWithMutationConfirmation({
    required Map<String,dynamic> payload,
    required Future<Map<String,dynamic>> Function(Map<String,dynamic>) send,
    required Future<String?> Function() promptPassword,
  }) async {
    final initial = Map<String,dynamic>.from(jsonDecode(jsonEncode(payload)) as Map);
    try {
      return await send(initial);
    } on EduTrackRequestException catch (error) {
      if (error.code != 'MUTATION_PASSWORD_REQUIRED' || initial.containsKey('confirmPassword')) {
        rethrow;
      }
      final confirmation = await promptPassword();
      if (confirmation == null || confirmation.isEmpty) {
        throw const EduTrackRequestException('MUTATION_CANCELLED', 'Action cancelled. No change was made.');
      }
      return send({...initial, 'confirmPassword': confirmation});
    }
  }

  Future<String?> _requestMutationPassword() async {
    final previous = _mutationPromptTail;
    final completion = Completer<void>();
    _mutationPromptTail = completion.future;
    if (previous != null) await previous;
    try {
      return await _showMutationPasswordDialog();
    } finally {
      if (identical(_mutationPromptTail, completion.future)) _mutationPromptTail = null;
      completion.complete();
    }
  }

  Future<String?> _showMutationPasswordDialog() async {
    final navigator = navigatorKey.currentState;
    final context = navigator?.overlay?.context;
    if (navigator == null || context == null || !context.mounted) return null;
    final controller = TextEditingController();
    final route = DialogRoute<String>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) {
        void submit() {
          if (controller.text.isNotEmpty) Navigator.pop(dialogContext, controller.text);
        }
        return AlertDialog(
          title: const Text('Confirm your password'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            const Text('Enter the current password for your signed-in account to continue.'),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              autofocus: true,
              obscureText: true,
              autocorrect: false,
              enableSuggestions: false,
              autofillHints: null,
              decoration: const InputDecoration(labelText: 'Current password'),
              onSubmitted: (_) => submit(),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(dialogContext), child: const Text('Cancel')),
            FilledButton(onPressed: submit, child: const Text('Confirm')),
          ],
        );
      },
    );
    try {
      final confirmation = await navigator.push(route);
      await route.completed;
      return confirmation;
    } finally {
      controller.clear();
      controller.dispose();
    }
  }

  Future<Map<String, dynamic>> signIn(String loginId, String password) async {
    await phonePush.reset();
    final token = await _execute(
      'auth.login',
      payload: {'loginId': loginId, 'password': password},
    );
    try {
      final session=await account.createSession(
        tokenId: token['tokenId'] as String,
        secret: token['secret'] as String,
      );
      if(session.userId!=token['userId']){
        try{await account.deleteSession(sessionId:session.$id);}catch(_){}
        throw _sessionChanged;
      }
      _boundAuthUserId=session.userId;_boundSessionId=session.$id;_sessionGeneration++;
      final profile = await currentProfile();
      return profile;
    } catch (_) {
      final sessionId=_boundSessionId;
      _boundAuthUserId=null;_boundSessionId=null;_sessionGeneration++;
      if(sessionId!=null){try{await account.deleteSession(sessionId:sessionId);}catch(_){}}
      rethrow;
    }
  }

  Future<Map<String, dynamic>> currentProfile() async {
    final accountState = await _execute('auth.me', authenticated: true);
    final profile=Map<String, dynamic>.from(accountState['profile'] as Map);
    if(profile['authUserId']!=_boundAuthUserId)throw _sessionChanged;
    unawaited(phonePush.bind(profile));
    return profile;
  }

  Future<Map<String, dynamic>?> restoreSession() async {
    try {
      final session=await account.getSession(sessionId:'current').timeout(const Duration(seconds:8));
      final actual=await account.get().timeout(const Duration(seconds:8));
      if(session.userId!=actual.$id)throw _sessionChanged;
      _boundAuthUserId=actual.$id;_boundSessionId=session.$id;_sessionGeneration++;
      return await currentProfile().timeout(const Duration(seconds: 8));
    } catch (_) {
      _boundAuthUserId=null;_boundSessionId=null;_sessionGeneration++;
      await phonePush.reset();
      return null;
    }
  }

  Future<void> changePassword(String newPassword, {String? currentPassword}) async {
    await _execute(
      'auth.changePassword',
            payload: {
        'newPassword': newPassword,
        if (currentPassword != null) 'currentPassword': currentPassword,
      },
      authenticated: true,
    );
  }


  static const _maxTransferBytes = 50000000;
  static const _uploadChunk = 5 * 1024 * 1024;
  static const _downloadChunk = 512 * 1024;

  bool _chunkCapability(Map<String, dynamic> capability) {
    final c = capability['chunked'];
    return c is Map && c['version'] == 'private-chunk-v2' &&
        c['entityTypes'] is List && (c['entityTypes'] as List).contains('study_material') && (c['entityTypes'] as List).every((t)=>['study_material','notice','complaint'].contains(t)) && c['maxBytes'] == _maxTransferBytes && c['uploadChunkBytes'] == _uploadChunk &&
        c['downloadChunkBytes'] == _downloadChunk;
  }

  Future<List<Map<String, dynamic>>> prepareAttachments(List<PlatformFile> files, {String entityType = ""}) async {
    if (files.isEmpty) return [];
    final capability = await request('files.capabilities',payload:{'noticeChunks':true,'complaintChunks':true});
    if (capability['version'] != 'private-inline-v1') throw Exception('Secure attachments are not available yet.');
    final maxBytes = (capability['maxBytes'] as num).toInt();
    final chunked = _chunkCapability(capability) && ((capability['chunked'] as Map)['entityTypes'] as List).contains(entityType);
    final limit = chunked ? _maxTransferBytes : maxBytes;
    final extension = RegExp(r'\.(pdf|doc|docx|ppt|pptx|xls|xlsx|txt|zip|png|jpg|jpeg|webp|mp4|mp3|m4a)$', caseSensitive: false);
    final result = <Map<String, dynamic>>[];
    for (final file in files) {
      final size = await file.length();
      if (!extension.hasMatch(file.name) || size == null || size <= 0 || size > limit) {
        throw Exception('Unsupported file or file exceeds ${chunked ? '50 MB' : '512 KiB'}: ${file.name}');
      }
      if (chunked && size > maxBytes) {
        result.add({'fileName': file.name, 'source': file, 'sizeBytes': size});
      } else {
        final bytes = await file.readAsBytes();
        if (bytes.isEmpty || bytes.length != size || bytes.length > maxBytes) throw Exception('File changed or exceeds the secure size limit.');
        result.add({'fileName': file.name, 'base64': base64Encode(bytes)});
      }
    }
    return result;
  }

  Future<Map<String, dynamic>> _retryTransfer(String action, Map<String, dynamic> payload) async {
    for (var attempt = 0; ; attempt++) {
      try { return await request(action, payload: payload); }
      catch (error) {
        if (attempt >= 2) rethrow;
        if (error is EduTrackRequestException && error.code == 'UPLOAD_BUSY') {
          await Future<void>.delayed(const Duration(seconds: 31));
        } else if (error is EduTrackRequestException && error.code != 'REQUEST_FAILED') {
          rethrow;
        } else {
          await Future<void>.delayed(const Duration(milliseconds: 1500));
        }
      }
    }
  }

  Future<void> _uploadChunked(String type, String id, Map<String, dynamic> file, void Function(String phase,double? progress) report) async {
    if (!['study_material','notice','complaint'].contains(type)) throw Exception('50 MB transfers are available for Study Materials, Notices and Complaint Box only.');
    final source = file['source'] as PlatformFile;
    final size = file['sizeBytes'] as int;
    final random = Random.secure();
    final requestId = List.generate(18, (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
    String? uploadId;
    try {
      final bytes = await source.readAsBytes();
      if (bytes.length != size || size > _maxTransferBytes) throw Exception('Selected file changed.');
      var status = await _retryTransfer('files.upload.begin', {'entityType':type,'entityId':id,
        'fileName':file['fileName'],'sizeBytes':size,'requestId':requestId});
      uploadId = status['uploadId'] as String;
      if (status['chunkBytes'] != _uploadChunk || !['open','completed'].contains(status['status'])) throw Exception('Invalid upload session.');
      final total = (size / _uploadChunk).ceil();
      report("Uploading",0);
      for (var index = 0; index < total && status['status'] != 'completed'; index++) {
        final start = index*_uploadChunk;
        final end = min(size,start+_uploadChunk);
        final encoded = base64Encode(Uint8List.sublistView(bytes,start,end));
        status = await _retryTransfer('files.upload.chunk',{'uploadId':uploadId,'index':index,'base64':encoded});
        final next=status['nextIndex'];
        if (next is! int || next < index+1 || next > total) throw Exception('Invalid chunk acknowledgement.');
        report('Uploading',end/size);
      }
      report('Finalizing',1);
      final result = await _retryTransfer('files.upload.finish', {'uploadId':uploadId});
      if (result['attachment'] is! Map || (result['attachment'] as Map)[r'$id']==null) throw Exception('Attachment completion not confirmed.');
    } catch (_) {
      if (uploadId != null) {
        try { await _retryTransfer('files.upload.abort',{'uploadId':uploadId}); } catch (_) {}
      }
      rethrow;
    }
  }

  Future<List<String>> uploadAttachments(String type, String id, List<Map<String, dynamic>> files, {void Function(String label,double? progress)? onProgress}) async {
    final errors = <String>[];
    for (final (index,file) in files.indexed) {
      void report(String phase,double? progress) => onProgress?.call('$phase ${index+1}/${files.length}: ${file['fileName']}',progress);
      try {
        report('Uploading',null);
        if (file.containsKey('source')) {
          await _uploadChunked(type,id,file,report);
        } else {
          final result=await request('files.upload', payload: {'entityType': type, 'entityId': id, ...file});
          if(result['attachment'] is! Map || (result['attachment'] as Map)[r'$id']==null) throw Exception('Attachment completion not confirmed.');
        }
        report('Uploaded',1);
      } catch (error) { errors.add('${file['fileName']}: $error'); }
    }
    return errors;
  }

  Future<PrivateAttachment> fetchAttachment(String attachmentId, {void Function(double?)? onProgress, bool recordMaterialOpen = false}) async {
    if(attachmentId.isEmpty) throw Exception('This attachment is unavailable.');
    onProgress?.call(null);
    final capability = await request('files.capabilities',payload:{'noticeChunks':true,'complaintChunks':true});
    Future<PrivateAttachment> inline() async {
      final file = await request('files.download', payload: {'attachmentId': attachmentId, if(recordMaterialOpen) 'recordMaterialOpen':true});
      final bytes=base64Decode(file['base64'].toString());
      if(bytes.isEmpty||bytes.length>_maxTransferBytes)throw Exception('Invalid attachment size.');
      onProgress?.call(1);
      return PrivateAttachment(file['fileName'].toString(), file['mimeType']?.toString() ?? 'application/octet-stream',bytes);
    }
    if (!_chunkCapability(capability)) return inline();
    final info=await request('files.download.info',payload:{'attachmentId':attachmentId});
    if (info['transferMode'] == 'inline') return inline();
    final size=info['sizeBytes'];
    final revision=info['revision'];
    if(info['transferMode'] != 'chunked' || size is! int || size<=0 || size>_maxTransferBytes || info['chunkBytes']!=_downloadChunk || revision is! String) {
      throw Exception('Invalid download metadata.');
    }
    final bytes=Uint8List(size);
    for(var offset=0;offset<size;offset+=_downloadChunk){
      final part=await _retryTransfer('files.download.chunk',{'attachmentId':attachmentId,'offset':offset,'revision':revision,if(recordMaterialOpen && offset==0) 'recordMaterialOpen':true});
      final chunk=base64Decode(part['base64'].toString());
      if(part['offset']!=offset || part['revision']!=revision || chunk.length!=min(_downloadChunk,size-offset)) {
        throw Exception('Invalid download chunk.');
      }
      bytes.setRange(offset,offset+chunk.length,chunk);
      onProgress?.call((offset+chunk.length)/size);
    }
    return PrivateAttachment(info['fileName'].toString(),info['mimeType']?.toString()??'application/octet-stream',bytes);
  }

  Future<void> saveAttachment(PrivateAttachment attachment) async {
    await FilePicker.saveFile(fileName:attachment.fileName,bytes:attachment.bytes,mimeType:attachment.mimeType);
  }
  Future<void> downloadAttachment(String attachmentId, {bool recordMaterialOpen = false}) async {
    await saveAttachment(await fetchAttachment(attachmentId,recordMaterialOpen:recordMaterialOpen));
  }

  Future<void> signOut() async {
    final expected=_boundAuthUserId;
    String? sessionId=_boundSessionId;
    final generation=++_sessionGeneration;
    await phonePush.reset();
    try {
      if(expected!=null){await _execute('auth.logout',authenticated:true,expectedAuthUserId:expected,expectedGeneration:generation);}
      else {try{sessionId=(await account.getSession(sessionId:'current')).$id;}catch(_){}}
    } finally {
      if(generation==_sessionGeneration){_boundAuthUserId=null;_boundSessionId=null;_sessionGeneration++;}
      if(sessionId!=null){try{await account.deleteSession(sessionId:sessionId);}catch(_){}}
    }
  }
}
