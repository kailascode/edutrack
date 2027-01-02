import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/biometric_unlock.dart';
import 'package:mobile_app/complaint_box.dart';
import 'package:mobile_app/edutrack_api.dart';

void main(){
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel=MethodChannel('edutrack.biometric_unlock');
  final messenger=TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  setUp(()=>BiometricUnlock.debugAndroidOverride=true);
  tearDown(() {
    BiometricUnlock.debugAndroidOverride=null;
    messenger.setMockMethodCallHandler(channel,null);
    EduTrackApi.debugRequestOverride=null;
  });
  test('Only valid aggregate counts display', (){
    expect(parseComplaintCount(0),0);
    expect(parseComplaintCount(12),12);
    expect(parseComplaintCount(-1),isNull);
    expect(parseComplaintCount('12'),isNull);
    expect(parseComplaintCount(null),isNull);
  });
  test('Saved biometric requires same account and success', () async {
    var allow=false, calls=0;
    messenger.setMockMethodCallHandler(channel,(call) async {
      if(call.method=='binding')return 'account1';
      if(call.method=='authenticateRestore'){calls++;return allow?'unlocked':'passwordRequired';}
      throw PlatformException(code:'unexpected');
    });
    expect(await BiometricUnlock.unlockRestore('account2'),BiometricRestoreResult.passwordRequired);
    expect(calls,0);
    expect(await BiometricUnlock.unlockRestore('account1'),BiometricRestoreResult.passwordRequired);
    allow=true;
    expect(await BiometricUnlock.unlockRestore('account1'),BiometricRestoreResult.unlocked);
    expect(calls,2);
  });
  test('Unconfigured account remains password-based', () async {
    messenger.setMockMethodCallHandler(channel,(call) async {
      expect(call.method,'binding');
      return null;
    });
    expect(await BiometricUnlock.unlockRestore('account1'),BiometricRestoreResult.unlocked);
  });
  testWidgets('Complaint open records only on detail entry and refreshes count',(tester)async{
    var opened=0;
    EduTrackApi.debugRequestOverride=(action,payload)async{
      if(action=='complaints.list')return {
        'complaints':[{'id':'item1','body':'Campus issue','authorRole':'student','status':'published','expectedAttachments':0,'attachments':[],'viewCount':opened==0?4:5}],
        'drafts':[],'unreadCount':opened==0?1:0,
      };
      if(action=='complaints.open'){
        expect(payload,{'id':'item1'});opened++;return {'id':'item1','viewCount':5,'unreadCount':0};
      }
      throw StateError('Unexpected action');
    };
    await tester.pumpWidget(const MaterialApp(home:ComplaintBoxScreen(role:'staff')));
    await tester.pumpAndSettle();
    expect(opened,0);
    expect(find.text('1 unread'),findsOneWidget);
    await tester.tap(find.text('Campus issue'));
    await tester.pumpAndSettle();
    expect(opened,1);
    expect(find.text('5'),findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('1 unread'),findsNothing);
    expect(find.text('5'),findsOneWidget);
  });
}
