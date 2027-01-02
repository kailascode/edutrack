import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/complaint_box.dart';
import 'package:mobile_app/edutrack_api.dart';

Map<String,dynamic> row(String id,{String body='Course laboratory equipment needs repair.',String role='student',bool mine=false,bool canDelete=false,String status='published',int expected=0,List<Map<String,dynamic>> attachments=const []})=>{
  'id':id,'body':body,'authorRole':role,'createdAt':'2027-01-01T10:00:00Z',
  'isMine':mine,'canDelete':canDelete,'status':status,'expectedAttachments':expected,'attachments':attachments,
  'uploaderId':'must-not-show-private-id','uploaderEmail':'must-not-show@example.test',
};
void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  Future<void> mount(WidgetTester tester,String role) async {
    tester.view.physicalSize=const Size(430,1000);
    tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(MaterialApp(home:ComplaintBoxScreen(role:role)));
    await tester.pumpAndSettle();
  }
  test('neutral attachment names and draft positions do not preserve original filename',(){
    expect(neutralComplaintAttachmentName('Student 123 Personal Photo.JPG',2),'complaint-attachment-2.jpg');
    expect(missingComplaintPositions(4,['complaint-attachment-1.pdf','complaint-attachment-3.jpg']),[2,4]);
    expect(()=>missingComplaintPositions(2,['complaint-attachment-1.png','complaint-attachment-1.pdf']),throwsFormatException);
    expect(()=>neutralComplaintAttachmentName('malicious.exe',1),throwsFormatException);
  });
  testWidgets('Admin sees compact list, role-only detailed text/media and can remove with password',(tester)async{
    final calls=<Map<String,dynamic>>[];
    var removed=false;
    EduTrackApi.debugRequestOverride=(action,payload)async{
      calls.add({'action':action,...payload});
      if(action=='complaints.list')return {'complaints':removed?[]:[row('abc',canDelete:true,expected:1,attachments:[{'attachmentId':'a1','fileName':'complaint-attachment-1.pdf','fileSize':120,'mimeType':'application/pdf'}])],'drafts':[],'nextCursor':null};
      if(action=='complaints.delete'){expect(payload,{'ids':['abc'],'confirmPassword':'confirmation-only'});removed=true;return {'deletedCount':1};}
      throw StateError('Unexpected action $action');
    };
    await mount(tester,'admin');
    expect(find.byKey(const Key('new-complaint')),findsNothing);
    expect(find.byKey(const ValueKey('complaint-item-abc')),findsOneWidget);
    expect(find.textContaining('must-not-show'),findsNothing);
    await tester.tap(find.byKey(const ValueKey('complaint-item-abc')));
    await tester.pumpAndSettle();
    expect(find.text('Complaint details'),findsOneWidget);
    expect(find.text('Student'),findsOneWidget);
    expect(find.text('complaint-attachment-1.pdf'),findsOneWidget);
    expect(find.textContaining('must-not-show'),findsNothing);
    await tester.tap(find.byKey(const Key('remove-complaint')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('complaint-delete-password')),'confirmation-only');
    await tester.tap(find.text('Confirm remove'));
    await tester.pumpAndSettle();
    expect(removed,isTrue);
    expect(find.text('No complaints yet.'),findsOneWidget);
    expect(calls.where((x)=>x['action']=='complaints.delete').length,1);
  });
  testWidgets('Student text complaint requires campus consent before create',(tester)async{
    final calls=<Map<String,dynamic>>[];
    var created=false;
    const body='Please improve the public study area.';
    EduTrackApi.debugRequestOverride=(action,payload)async{
      calls.add({'action':action,...payload});
      if(action=='complaints.list')return {'complaints':created?[row('new',body:body,mine:true,canDelete:true)]:[],'drafts':[],'nextCursor':null};
      if(action=='complaints.create'){
        expect(payload['body'],body);expect(payload['campusVisibleConsent'],true);expect(payload['attachmentCount'],0);
        final expiry=DateTime.parse(payload['expiresAt'] as String);expect(expiry.isUtc,true);expect(expiry.hour,18);expect(expiry.minute,29);expect(expiry.second,59);expect(expiry.isAfter(DateTime.now().toUtc()),true);
        created=true;return {'complaint':row('new',body:body,mine:true,canDelete:true)};
      }
      throw StateError('Unexpected $action');
    };
    await mount(tester,'student');
    expect(find.text('Campus feed'),findsOneWidget);
    expect(find.byKey(const Key('complaint-body')),findsNothing);
    expect(find.textContaining('Attach files'),findsNothing);
    expect(tester.widget<FloatingActionButton>(find.byKey(const Key('new-complaint'))).tooltip,'Add complaint');
    final plus=tester.getCenter(find.byKey(const Key('new-complaint')));
    expect(plus.dx,greaterThan(300));expect(plus.dy,greaterThan(850));
    await tester.tap(find.byKey(const Key('new-complaint')));
    await tester.pumpAndSettle();
    final publish=find.byKey(const Key('publish-complaint'));
    expect(tester.widget<FilledButton>(publish).onPressed,isNull);
    await tester.enterText(find.byKey(const Key('complaint-body')),body);
    await tester.pumpAndSettle();
    expect(tester.widget<FilledButton>(publish).onPressed,isNull);
    final consent=find.byKey(const Key('complaint-consent'));
    await tester.ensureVisible(consent);
    await tester.tap(consent);
    await tester.pumpAndSettle();
    expect(tester.widget<FilledButton>(publish).onPressed,isNull);
    final expiry=find.byKey(const Key('complaint-expiry-date'));await tester.ensureVisible(expiry);await tester.tap(expiry);await tester.pumpAndSettle();await tester.tap(find.text('OK'));await tester.pumpAndSettle();
    expect(tester.widget<FilledButton>(publish).onPressed,isNotNull);
    await tester.ensureVisible(publish);await tester.tap(publish);
    await tester.pumpAndSettle();
    expect(created,isTrue);
    expect(find.byKey(const ValueKey('complaint-item-new')),findsOneWidget);
    expect(calls.where((x)=>x['action']=='complaints.create').length,1);
  });
  testWidgets('Staff sees only their private drafts and cannot remove another owner complaint',(tester)async{
    EduTrackApi.debugRequestOverride=(action,payload)async=>{
      'complaints':[row('other',role:'student')],
      'drafts':[row('mine',role:'staff',mine:true,canDelete:true,status:'draft',expected:2),row('notmine',status:'draft',expected:1)],
      'nextCursor':null,
    };
    await mount(tester,'staff');
    expect(find.byKey(const Key('new-complaint')),findsOneWidget);
    expect(find.text('Your private drafts'),findsOneWidget);
    expect(find.byKey(const Key('complaint-body')),findsNothing);
    expect(find.byKey(const ValueKey('complaint-item-mine')),findsNothing);
    await tester.tap(find.text('Your private drafts'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('complaint-item-mine')),findsOneWidget);
    expect(find.byKey(const ValueKey('complaint-item-notmine')),findsNothing);
    await tester.tap(find.byKey(const ValueKey('complaint-item-other')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('remove-complaint')),findsNothing);
  });
  for(final role in ['staff','student']){
    testWidgets('$role selects only own complaints and password-confirmed bulk deletes',(tester)async{
      final calls=<Map<String,dynamic>>[];
      bool deleted=false;
      EduTrackApi.debugRequestOverride=(action,payload)async{
        if(action=='complaints.list')return {'complaints':[if(!deleted)...[row('own1',role:role,mine:true,canDelete:true),row('own2',role:role,mine:true,canDelete:true)],row('other',role:role,canDelete:true)],'drafts':[],'nextCursor':null};
        if(action=='complaints.delete'){calls.add(payload);expect(payload,{'ids':['own1','own2'],'confirmPassword':'confirm-only'});deleted=true;return {'deletedCount':2};}
        throw StateError('Unexpected $action');
      };
      await mount(tester,role);
      await tester.tap(find.byKey(const Key('select-complaints')));await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('select-complaint-other')),findsNothing);
      expect(find.byKey(const ValueKey('select-complaint-own1')),findsOneWidget);
      await tester.tap(find.byKey(const Key('select-all-complaints')));await tester.pumpAndSettle();
      expect(find.text('2/20 selected'),findsOneWidget);
      await tester.tap(find.byKey(const Key('delete-selected-complaints')));await tester.pumpAndSettle();
      expect(calls,isEmpty);await tester.enterText(find.byKey(const Key('complaint-bulk-password')),'confirm-only');
      await tester.tap(find.byKey(const Key('confirm-bulk-complaint-delete')));await tester.pumpAndSettle();
      expect(deleted,true);expect(calls.length,1);
      expect(find.byKey(const ValueKey('complaint-item-other')),findsOneWidget);
      expect(find.byKey(const ValueKey('complaint-item-own1')),findsNothing);
    });
  }
  test('private download negotiates complaint chunks and verifies byte ranges',()async{
    final calls=<String>[];
    EduTrackApi.debugRequestOverride=(action,payload)async{
      calls.add(action);
      if(action=='files.capabilities'){
        expect(payload,{'noticeChunks':true,'complaintChunks':true});
        return {'chunked':{'version':'private-chunk-v2','entityTypes':['study_material','notice','complaint'],'maxBytes':50000000,'uploadChunkBytes':5*1024*1024,'downloadChunkBytes':512*1024}};
      }
      if(action=='files.download.info')return {'transferMode':'chunked','sizeBytes':1,'downloadChunkBytes':512*1024,'chunkBytes':512*1024,'revision':'r1','fileName':'complaint-attachment-1.txt','mimeType':'text/plain'};
      if(action=='files.download.chunk')return {'offset':0,'revision':'r1','base64':'QQ=='};
      throw StateError('Unexpected $action');
    };
    final file=await EduTrackApi.instance.fetchAttachment('a1');
    expect(file.bytes,[65]);
    expect(calls,['files.capabilities','files.download.info','files.download.chunk']);
  });
}
