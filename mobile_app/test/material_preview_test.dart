import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_app/material_preview.dart';
import 'package:mobile_app/edutrack_api.dart';

Uint8List bytes(String text)=>Uint8List.fromList(utf8.encode(text));

void main(){
  test('material preview allows verified local PDF, images and Office excerpts only',(){
    expect(classifyMaterialPreview('notes.pdf',bytes('%PDF-1.7')),MaterialPreviewKind.pdf);
    expect(classifyMaterialPreview('notes.png',Uint8List.fromList([137,80,78,71,13,10,26,10])),MaterialPreviewKind.image);
    expect(classifyMaterialPreview('notes.jpg',Uint8List.fromList([255,216,255])),MaterialPreviewKind.image);
    expect(classifyMaterialPreview('notes.txt',bytes('Study notes')),MaterialPreviewKind.text);
    expect(classifyMaterialPreview('notes.docx',Uint8List.fromList([80,75,3,4])),MaterialPreviewKind.office);
    expect(classifyMaterialPreview('notes.xlsx',Uint8List.fromList([80,75,3,4])),MaterialPreviewKind.office);
    expect(classifyMaterialPreview('fake.pdf',bytes('<script>test</script>')),MaterialPreviewKind.unsupported);
    expect(classifyMaterialPreview('fake.jpg',bytes('<svg>')),MaterialPreviewKind.unsupported);
    expect(classifyMaterialPreview('notes.svg',bytes('<svg>')),MaterialPreviewKind.unsupported);
    expect(classifyMaterialPreview('notes.txt',Uint8List(1024*1024+1)),MaterialPreviewKind.unsupported);
    expect(supportsMaterialPreview('old.doc'),isFalse);
  });

  test('fetching a private attachment does not call system save and preserves exact bytes',() async{
    final calls=<String>[];
    EduTrackApi.debugRequestOverride=(action,payload) async{
      calls.add(action);
      if(action=='files.capabilities')return {};
      expect(action,'files.download');
      expect(payload['attachmentId'],'fixture-attachment');
      expect(payload.containsKey('recordMaterialOpen'),isFalse);
      return {'fileName':'study.txt','mimeType':'text/plain','base64':base64Encode(bytes('study'))};
    };
    try{
      final result=await EduTrackApi.instance.fetchAttachment('fixture-attachment');
      expect(result.fileName,'study.txt');
      expect(utf8.decode(result.bytes),'study');
      expect(calls,['files.capabilities','files.download']);
    }finally{EduTrackApi.debugRequestOverride=null;}
  });

  test('tracking opt-in marks only authorized inline or chunk data requests, never capability or metadata',() async{
    const chunkSize=512*1024;
    for(final chunked in [false,true]){
      for(final record in [false,true]){
        final dataCalls=<Map<String,dynamic>>[];
        EduTrackApi.debugRequestOverride=(action,payload) async{
          if(action=='files.capabilities'){
            expect(payload.containsKey('recordMaterialOpen'),isFalse);
            return chunked?{'chunked':{'version':'private-chunk-v2','entityTypes':['study_material','notice','complaint'],'maxBytes':50000000,'uploadChunkBytes':5*1024*1024,'downloadChunkBytes':chunkSize}}:{};
          }
          if(action=='files.download.info'){
            expect(payload,{'attachmentId':'fixture-attachment'});
            return {'transferMode':'chunked','sizeBytes':chunkSize+1,'chunkBytes':chunkSize,'revision':'r1','fileName':'study.txt','mimeType':'text/plain'};
          }
          dataCalls.add(payload);
          final marked=record&&(action=='files.download'||payload['offset']==0);
          expect(payload['recordMaterialOpen'],marked?true:null);
          if(!marked)expect(payload.containsKey('recordMaterialOpen'),isFalse);
          expect(payload['attachmentId'],'fixture-attachment');
          if(action=='files.download'){
            return {'fileName':'study.txt','mimeType':'text/plain','base64':base64Encode(bytes('study'))};
          }
          expect(action,'files.download.chunk');
          final offset=payload['offset'] as int;
          return {'offset':offset,'revision':'r1','base64':base64Encode(Uint8List(offset==0?chunkSize:1))};
        };
        try{
          final file=await EduTrackApi.instance.fetchAttachment('fixture-attachment',recordMaterialOpen:record);
          expect(file.bytes.length,chunked?chunkSize+1:5);
          expect(dataCalls.length,chunked?2:1);
          if(chunked)expect(dataCalls.map((p)=>p['offset']),[0,chunkSize]);
        }finally{EduTrackApi.debugRequestOverride=null;}
      }
    }
  });

  testWidgets('text preview displays authorized bytes and a separate download action',(tester) async{
    EduTrackApi.debugRequestOverride=(action,payload) async{
      if(action=='files.capabilities')return {};
      expect(action,'files.download');
      expect(payload.containsKey('recordMaterialOpen'),isFalse); // Generic complaint preview opts out.
      return {'fileName':'study.txt','mimeType':'text/plain','base64':base64Encode(bytes('Synthetic study notes.'))};
    };
    try{
      await tester.pumpWidget(const MaterialApp(home:MaterialPreviewPage(attachmentId:'fixture',fileName:'study.txt')));
      await tester.pumpAndSettle();
      expect(find.text('Synthetic study notes.'),findsOneWidget);
      expect(find.text('Download original'),findsOneWidget);
    }finally{
      EduTrackApi.debugRequestOverride=null;
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('PDF preview calls local renderer and navigates pages without saving',(tester) async{
    final messenger=TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    const channel=MethodChannel('edutrack.material_preview');
    final calls=<String>[];
    final pixel=base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTdEAAAAASUVORK5CYII=');
    messenger.setMockMethodCallHandler(channel,(call) async{
      calls.add(call.method);
      switch(call.method){
        case 'openPdf':
          expect(call.arguments['bytes'],bytes('%PDF-1.7 synthetic'));
          return {'session':'fixture-session','pageCount':2};
        case 'renderPdfPage':return pixel;
        case 'closePdf':return null;
      }
      throw Exception('unexpected channel');
    });
    EduTrackApi.debugRequestOverride=(action,payload) async{
      if(action=='files.capabilities')return {};
      expect(action,'files.download');
      return {'fileName':'fixture.pdf','mimeType':'application/pdf','base64':base64Encode(bytes('%PDF-1.7 synthetic'))};
    };
    try{
      await tester.pumpWidget(const MaterialApp(home:MaterialPreviewPage(attachmentId:'fixture',fileName:'fixture.pdf')));
      await tester.pumpAndSettle();
      expect(find.text('Page 1 of 2'),findsOneWidget);
      await tester.tap(find.byTooltip('Next page'));
      await tester.pumpAndSettle();
      expect(find.text('Page 2 of 2'),findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await tester.pumpAndSettle();
      expect(calls,['openPdf','renderPdfPage','renderPdfPage','closePdf']);
    }finally{
      EduTrackApi.debugRequestOverride=null;
      messenger.setMockMethodCallHandler(channel,null);
    }
  });
}
