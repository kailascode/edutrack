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
}