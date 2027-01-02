import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_app/biometric_unlock.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/main.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/staff_workspace.dart';

class RestoreFixture extends LoginAuth {
  RestoreFixture(this.profile);
  Map<String,dynamic>? profile;
  int restored=0,signedOut=0,manualSignIn=0;
  @override Future<Map<String,dynamic>?> restoreSession()async{restored++;return profile;}
  @override Future<void> signOut()async{signedOut++;profile=null;}
  @override Future<Map<String,dynamic>> signIn(String id,String password)async{manualSignIn++;throw StateError('No manual login expected');}
}
class DelayedRestoreFixture extends RestoreFixture {
  DelayedRestoreFixture():super(null);
  final pending=Completer<Map<String,dynamic>?>();
  @override Future<Map<String,dynamic>?> restoreSession(){restored++;return pending.future;}
}
void main(){
 tearDown(()=>EduTrackApi.debugRequestOverride=null);
 Future<Map<String,dynamic>> mock(String action,Map<String,dynamic> payload)async{
  switch(action){
   case 'admin.departments.list':return {'departments':[]};
   case 'admin.students.list':return {'students':[]};
   case 'admin.staff.list':return {'staff':[]};
   case 'staff.classes.list':return {'classes':[]};
   case 'staff.assignments.list':return {'assignments':[]};
   case 'staff.notices.list':case 'student.notices.list':return {'notices':[]};
   case 'staff.materials.list':case 'student.materials.list':return {'materials':[],'subjects':[]};
   case 'student.dashboard':return {'summary':{}};
   case 'student.attendance.get':return {'records':[],'subjectStats':[]};
   case 'student.assignments.list':return {'pending':[],'submitted':[],'graded':[]};
   case 'student.content.hidden.list':return {'hidden':[]};
   case 'notifications.list':return {'notifications':[]};
   default:throw StateError('Unexpected fixture route $action');
  }
 }
 for(final role in ['admin','staff','student']){
  testWidgets('Verified saved $role session restores without stored password or manual login',(t)async{
   EduTrackApi.debugRequestOverride=mock;
   final auth=RestoreFixture({'loginId':'fixture','role':role,'isActive':true,'mustChangePassword':false});
   await t.pumpWidget(MaterialApp(home:LoginScreen(auth:auth,restoreOnStart:true)));await t.pumpAndSettle();
   expect(auth.restored,1);expect(auth.manualSignIn,0);
   if(role=='admin'){expect(t.widget<AdminWorkspaceScreen>(find.byType(AdminWorkspaceScreen)).initialPassword,'');}
   else if(role=='staff'){expect(t.widget<StaffWorkspaceScreen>(find.byType(StaffWorkspaceScreen)).initialPassword,'');}
   else {expect(t.widget<DashboardScreen>(find.byType(DashboardScreen)).initialPassword,'');}
   await t.pumpWidget(const SizedBox.shrink());
  });
 }
 testWidgets('Startup waits on a splash, never flashing the login form for a valid session',(t)async{
  EduTrackApi.debugRequestOverride=mock;
  final auth=DelayedRestoreFixture();
  await t.pumpWidget(MaterialApp(home:LoginScreen(auth:auth,restoreOnStart:true)));
  await t.pump(const Duration(milliseconds:500));
  expect(find.text('Checking saved session'),findsOneWidget);
  expect(find.byType(TextField),findsNothing);
  expect(find.text('Sign In'),findsNothing);
  auth.pending.complete({'loginId':'fixture','role':'student','isActive':true,'mustChangePassword':false});
  await t.pump();await t.pump(const Duration(milliseconds:100));
  expect(find.text('Sign In'),findsNothing);
  await t.pumpAndSettle();
  expect(find.byType(DashboardScreen),findsOneWidget);
  expect(auth.manualSignIn,0);
  await t.pumpWidget(const SizedBox.shrink());
 });
 testWidgets('Back on biometric prompt exits without logout and requires fingerprint on next launch',(t)async{
  EduTrackApi.debugRequestOverride=mock;
  const biometric=MethodChannel('edutrack.biometric_unlock');
  final messenger=TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  BiometricUnlock.debugAndroidOverride=true;
  addTearDown((){
    BiometricUnlock.debugAndroidOverride=null;
    messenger.setMockMethodCallHandler(biometric,null);
    messenger.setMockMethodCallHandler(SystemChannels.platform,null);
  });
  var exitCalls=0,promptCalls=0,clears=0;
  var result='cancelled';
  messenger.setMockMethodCallHandler(biometric,(call)async{
    if(call.method=='binding')return 'account1';
    if(call.method=='authenticateRestore'){promptCalls++;return result;}
    if(call.method=='clear'){clears++;return null;}
    throw StateError('Unexpected biometric call');
  });
  messenger.setMockMethodCallHandler(SystemChannels.platform,(call)async{
    if(call.method=='SystemNavigator.pop')exitCalls++;
    return null;
  });
  final auth=RestoreFixture({'loginId':'fixture','role':'student','isActive':true,
    'mustChangePassword':false,'authUserId':'account1'});
  await t.pumpWidget(MaterialApp(home:LoginScreen(auth:auth,restoreOnStart:true)));
  await t.pumpAndSettle();
  expect(promptCalls,1);
  expect(exitCalls,1);
  expect(auth.signedOut,0);
  expect(clears,0);
  expect(auth.profile,isNotNull);
  expect(find.byType(DashboardScreen),findsNothing);
  expect(find.text('Sign In'),findsNothing);
  expect(find.text('Session locked'),findsOneWidget);
  // Simulate a fresh Android activity. The saved server session is unchanged,
  // but no workspace may open until the new startup prompt succeeds.
  await t.pumpWidget(const SizedBox.shrink());
  await t.pumpAndSettle();
  result='unlocked';
  await t.pumpWidget(MaterialApp(home:LoginScreen(auth:auth,restoreOnStart:true)));
  await t.pumpAndSettle();
  expect(auth.restored,2);
  expect(promptCalls,2);
  expect(auth.signedOut,0);
  expect(auth.manualSignIn,0);
  expect(exitCalls,1);
  expect(find.byType(DashboardScreen),findsOneWidget);
  await t.pumpWidget(const SizedBox.shrink());
 });

 testWidgets('Explicit password alternative requires sign-in, never opens saved workspace',(t)async{
  const biometric=MethodChannel('edutrack.biometric_unlock');
  final messenger=TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  BiometricUnlock.debugAndroidOverride=true;
  addTearDown((){
    BiometricUnlock.debugAndroidOverride=null;
    messenger.setMockMethodCallHandler(biometric,null);
    messenger.setMockMethodCallHandler(SystemChannels.platform,null);
  });
  var exitCalls=0;
  messenger.setMockMethodCallHandler(SystemChannels.platform,(call)async{
    if(call.method=='SystemNavigator.pop')exitCalls++;
    return null;
  });
  messenger.setMockMethodCallHandler(biometric,(call)async{
    if(call.method=='binding')return 'account1';
    if(call.method=='authenticateRestore')return 'passwordRequired';
    throw StateError('Unexpected biometric call');
  });
  final auth=RestoreFixture({'loginId':'fixture','role':'student','isActive':true,
    'mustChangePassword':false,'authUserId':'account1'});
  await t.pumpWidget(MaterialApp(home:LoginScreen(auth:auth,restoreOnStart:true)));
  await t.pumpAndSettle();
  expect(exitCalls,0);
  expect(auth.signedOut,1);
  expect(find.byType(DashboardScreen),findsNothing);
  expect(find.text('Sign In'),findsOneWidget);
 });

 testWidgets('Expired saved session leaves login form visible',(t)async{
  final auth=RestoreFixture(null);await t.pumpWidget(MaterialApp(home:LoginScreen(auth:auth,restoreOnStart:true)));await t.pumpAndSettle();
  expect(find.text('Sign In'),findsOneWidget);expect(auth.manualSignIn,0);
 });
 for(final profile in [{'loginId':'fixture','role':'student','isActive':false,'mustChangePassword':false},{'loginId':'fixture','role':'staff','isActive':true,'mustChangePassword':true}]){
  testWidgets('Inactive or first-login profile cannot restore into workspace: ${profile['role']}',(t)async{
   final auth=RestoreFixture(profile);await t.pumpWidget(MaterialApp(home:LoginScreen(auth:auth,restoreOnStart:true)));await t.pumpAndSettle();
   expect(find.text('Sign In'),findsOneWidget);expect(auth.signedOut,1);
  });
 }
}
