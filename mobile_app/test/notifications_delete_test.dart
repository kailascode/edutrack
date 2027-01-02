import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/main.dart';
import 'package:mobile_app/staff_workspace.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  for(final role in ['Staff','Student']){
    testWidgets('$role can delete own notifications with fresh password and server-confirmed result',(tester)async{
      tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
      final now=DateTime.now().toIso8601String();
      final firstMessage=role=='Student'?'You were marked absent for Mathematics.':'Message one';
      var rows=<Map<String,dynamic>>[{r'$id':'n1','title':'Fixture one','message':firstMessage,'notification_type':role=='Student'?'attendance':'notice','is_read':false,r'$createdAt':now},{r'$id':'n2','title':'Fixture two','message':'Message two','is_read':false,r'$createdAt':now}];
      final saved=<Map<String,dynamic>>[];
      EduTrackApi.debugRequestOverride=(action,payload)async{
        switch(action){
          case 'staff.classes.list':return {'classes':[]};
          case 'staff.assignments.list':return {'assignments':[]};
          case 'staff.notices.list':case 'student.notices.list':return {'notices':[]};
          case 'staff.materials.list':case 'student.materials.list':return {'materials':[],'subjects':[]};
          case 'student.dashboard':return {'summary':{}};
          case 'student.attendance.get':return {'records':[],'subjectStats':[]};
          case 'student.assignments.list':return {'pending':[],'submitted':[],'graded':[]};
          case 'notifications.list':expect(payload['includeAttendanceAbsence']==true,role=='Student');return {'notifications':rows};
          case 'notifications.markRead':
            expect(payload['includeAttendanceAbsence']==true,role=='Student');
            final row=rows.firstWhere((r)=>r[r'$id']==payload['id']);row['is_read']=true;return {'notification':row};
          case 'notifications.delete':
            expect(payload['includeAttendanceAbsence']==true,role=='Student');
            expect(payload['confirmPassword'],'newly-entered-fixture');saved.add(payload);rows=rows.where((r)=>!(payload['ids'] as List).contains(r[r'$id'])).toList();return {'deletedCount':(payload['ids'] as List).length};
          default:throw StateError('Unexpected $action');
        }
      };
      Future<void> tap(Finder f)async{await tester.ensureVisible(f);await tester.tap(f);await tester.pumpAndSettle();}
      final Widget home=role=='Staff'?StaffWorkspaceScreen(staffId:'fixture',initialPassword:'old-fixture',onPasswordChanged:(_){},onLogout:(){}):const DashboardScreen(role:'Student');
      await tester.pumpWidget(MaterialApp(home:home));await tester.pumpAndSettle();
      final tile=find.descendant(of:find.byType(GridView),matching:find.text('Notifications'));
      if(tile.evaluate().isNotEmpty){await tap(tile.first);}else{await tap(find.text('Notifications').first);}
      expect(find.text(firstMessage),findsOneWidget);
      expect(rows.every((row)=>row['is_read']==true),isTrue);
      expect(rows.length,2,reason:'Opening notifications must not delete history');
      await tap(find.text('Select All'));
      await tap(find.text('Delete Selected'));
      expect(find.text('Delete Notifications'),findsOneWidget);
      await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'newly-entered-fixture');
      await tap(find.text('Confirm Delete'));
      expect(saved.length,1);expect((saved.single['ids'] as List).toSet(),{'n1','n2'});
      expect(rows,isEmpty);expect(find.text(firstMessage),findsNothing);expect(find.text('Message two'),findsNothing);
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }

  testWidgets('Staff can select all 105 notified items, keep IDs after refresh, and delete in confirmed batches',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    final now=DateTime.now().toIso8601String();
    var rows=List.generate(105,(i)=><String,dynamic>{r'$id':'n$i','message':'Fixture $i','is_read':true,r'$createdAt':now});
    final calls=<List<String>>[];
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'staff.classes.list':return {'classes':[]};
        case 'staff.assignments.list':return {'assignments':[]};
        case 'staff.notices.list':return {'notices':[]};
        case 'staff.materials.list':return {'materials':[]};
        case 'notifications.list':return {'notifications':rows.map((r)=>Map<String,dynamic>.of(r)).toList()};
        case 'notifications.delete':
          expect(payload['confirmPassword'],'fixture-password');
          final ids=List<String>.from(payload['ids'] as List);
          expect(ids.length,lessThanOrEqualTo(20));
          calls.add(ids);
          rows=rows.where((r)=>!ids.contains(r[r'$id'])).toList();
          return {'deletedCount':ids.length};
        default:throw StateError('Unexpected $action');
      }
    };
    Future<void> tap(Finder f)async{await tester.ensureVisible(f);await tester.tap(f);await tester.pumpAndSettle();}
    await tester.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'fixture',initialPassword:'not-confirmation',onPasswordChanged:(_){},onLogout:(){})));
    await tester.pumpAndSettle();
    final nav=find.descendant(of:find.byType(NavigationBar),matching:find.text('Notifications'));
    await tap(nav);
    await tap(find.text('Select All'));
    expect(find.text('105 selected'),findsOneWidget);
    // Re-open current tab; server now returns new map and model instances.
    await tap(nav);
    expect(find.text('105 selected'),findsOneWidget);
    await tap(find.text('Delete Selected'));
    expect(find.textContaining('105 selected notification'),findsOneWidget);
    await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'fixture-password');
    await tap(find.text('Confirm Delete'));
    expect(calls.map((c)=>c.length),[20,20,20,20,20,5]);
    expect(calls.expand((x)=>x).toSet().length,105);
    expect(rows,isEmpty);
    expect(find.text('No notifications'),findsOneWidget);
    expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('Staff Notices shows incoming Admin notice while only own notice is selectable',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    final now=DateTime.now().toIso8601String();
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'staff.classes.list':return {'classes':[{'id':'class1','className':'CSE A','departmentName':'CSE','academicYear':'2024-2028','students':[],'subjects':[]}]};
        case 'staff.assignments.list':return {'assignments':[]};
        case 'staff.notices.list':return {'notices':[
          {r'$id':'admin','title':'College exam notice','content':'Read the notice','audience':'all','canManage':false,'publisherRole':'admin',r'$createdAt':now,'attachments':[]},
          {r'$id':'mine','title':'My class notice','content':'Own text','audience':'class','class_id':'class1','canManage':true,'publisherRole':'staff',r'$createdAt':now,'attachments':[]} ]};
        case 'staff.materials.list':return {'materials':[]};
        case 'notifications.list':return {'notifications':[]};
        default:throw StateError('Unexpected $action');
      }
    };
    Future<void> tap(Finder f)async{await tester.ensureVisible(f);await tester.tap(f);await tester.pumpAndSettle();}
    await tester.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'fixture',initialPassword:'fixture',onPasswordChanged:(_){},onLogout:(){})));
    await tester.pumpAndSettle();
    await tap(find.text('Notice'));
    expect(find.text('College exam notice'),findsOneWidget);
    expect(find.textContaining('Admin notice · College-wide'),findsOneWidget);
    await tap(find.text('Select'));
    await tap(find.text('Select All'));
    expect(find.text('1 selected'),findsOneWidget);
    final admin=find.ancestor(of:find.text('College exam notice'),matching:find.byType(ListTile));
    expect(find.descendant(of:admin,matching:find.byType(Checkbox)),findsNothing);
    expect(find.descendant(of:admin,matching:find.byIcon(Icons.delete_outline)),findsNothing);
    expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}