import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/main.dart';
void main(){
 tearDown(()=>EduTrackApi.debugRequestOverride=null);
 testWidgets('student hides and restores assignment through private preference API',(tester)async{
   tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
   final assignment={r'$id':'a1','title':'Homework fixture','description':'Fixture','subjectName':'Physics','due_date':'2099-12-01T12:00:00Z','attachments':[]};var hidden=false;final calls=<bool>[];
   EduTrackApi.debugRequestOverride=(action,payload)async{
    switch(action){
      case 'student.dashboard':return {'summary':{}};
      case 'student.attendance.get':return {'records':[],'subjectStats':[]};
      case 'student.assignments.list':return {'pending':[assignment],'submitted':[],'graded':[]};
      case 'student.notices.list':return {'notices':[]};
      case 'student.materials.list':return {'materials':[],'subjects':[]};
      case 'notifications.list':return {'notifications':[]};
      case 'student.content.hidden.list':return {'hidden':hidden?[{'entityType':'assignment','id':'a1'}]:[]};
      case 'student.content.visibility':
        expect(payload['confirmPassword'],'fixture');expect(payload['entityType'],'assignment');expect(payload['ids'],['a1']);hidden=payload['hidden'] as bool;calls.add(hidden);return {'updatedCount':1,'entityType':'assignment','ids':['a1'],'hidden':hidden};
      default:throw StateError('Unexpected $action');
    }
   };
   Future<void> tap(Finder f)async{await tester.ensureVisible(f);await tester.tap(f);await tester.pumpAndSettle();}
   await tester.pumpWidget(const MaterialApp(home:DashboardScreen(role:'Student')));await tester.pumpAndSettle();
   await tap(find.text('Assignments').first);expect(find.text('Homework fixture'),findsOneWidget);
   await tap(find.text('Select All'));await tap(find.text('Remove Selected'));await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'fixture');await tap(find.text('Confirm Remove'));
   expect(find.text('Homework fixture'),findsNothing);await tap(find.text('Show Removed'));expect(find.text('Homework fixture'),findsOneWidget);
   await tap(find.text('Select All'));await tap(find.text('Restore Selected'));await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'fixture');await tap(find.text('Confirm Restore'));await tap(find.text('Back to My List'));
   expect(find.text('Homework fixture'),findsOneWidget);expect(calls,[true,false]);expect(tester.takeException(),isNull);
   await tester.pumpWidget(const SizedBox.shrink());
 });
 testWidgets('student material actions remain below a long title and filename at phone widths',(tester)async{
   tester.view.physicalSize=const Size(320,900);tester.view.devicePixelRatio=1;
   addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
   final fileName='very-long-study-material-filename-for-a-narrow-phone.pdf';
   final material={r'$id':'m1','title':'Long study material title for a narrow phone','subject_id':'s1','subjectName':'Physics','attachments':[{r'$id':'a1','file_name':fileName}]};
   EduTrackApi.debugRequestOverride=(action,payload)async{
     switch(action){
       case 'student.dashboard':return {'summary':{}};
       case 'student.attendance.get':return {'records':[],'subjectStats':[]};
       case 'student.assignments.list':return {'pending':[],'submitted':[],'graded':[]};
       case 'student.notices.list':return {'notices':[]};
       case 'student.materials.list':return {'materials':[material],'subjects':[{r'$id':'s1','subject_name':'Physics'}]};
       case 'notifications.list':return {'notifications':[]};
       case 'student.content.hidden.list':return {'hidden':[]};
       default:throw StateError('Unexpected '+action);
     }
   };
   await tester.pumpWidget(const MaterialApp(home:DashboardScreen(role:'Student')));
   await tester.pumpAndSettle();
   await tester.tap(find.descendant(of:find.byType(NavigationBar),matching:find.text('Materials')));await tester.pumpAndSettle();
   await tester.ensureVisible(find.text('Physics'));
   await tester.tap(find.text('Physics'));await tester.pumpAndSettle();
   expect(find.text(fileName),findsOneWidget);
   expect(find.text('View'),findsOneWidget);expect(find.text('Download'),findsOneWidget);
   expect(tester.getRect(find.text(fileName)).bottom,lessThanOrEqualTo(tester.getRect(find.text('View')).top));
   expect(tester.getRect(find.text(fileName)).bottom,lessThanOrEqualTo(tester.getRect(find.text('Download')).top));
   expect(tester.takeException(),isNull);
   await tester.pumpWidget(const SizedBox.shrink());
 });}