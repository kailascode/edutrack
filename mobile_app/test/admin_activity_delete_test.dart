import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  void screen(WidgetTester tester){
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
  }
  Future<void> boot(WidgetTester tester) async {
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock-only',onLogout:(){})));
    await tester.pumpAndSettle();
  }
  Future<void> password(WidgetTester tester,String value) async {
    final fields=find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField));
    expect(fields,findsNWidgets(2));
    await tester.enterText(fields.at(0),value);
    await tester.enterText(fields.at(1),value);
    await tester.tap(find.widgetWithText(FilledButton,'Confirm'));
    await tester.pumpAndSettle();
  }
  testWidgets('Quick Access Notifications opens activity, selected dismiss persists server side',(tester)async{
    screen(tester);
    final audit=[{r'$id':'event1','action':'login_success','entity_type':'account',r'$createdAt':'2027-01-01T00:00:00Z'},
      {r'$id':'event2','action':'profile_updated','entity_type':'student',r'$createdAt':'2027-01-01T01:00:00Z'}];
    final hidden=<String>{};
    var dismissCalls=0;
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':return {'departments':[]};
        case 'admin.students.list':return {'students':[]};
        case 'admin.staff.list':return {'staff':[]};
        case 'admin.activity.list':expect(payload,{'limit':100});return {'logs':audit.where((r)=>!hidden.contains(r[r'$id'])).toList(),'total':audit.length-hidden.length};
        case 'admin.activity.dismiss':
          expect(payload,{'ids':['event1'],'confirmPassword':'mock-only'});
          dismissCalls++;hidden.add('event1');return {'dismissedCount':1};
        default:throw StateError('Unexpected fixture route $action');
      }
    };
    await boot(tester);
    expect(find.descendant(of:find.byType(GridView),matching:find.text('Notifications')),findsNothing);
    final tile=find.descendant(of:find.byType(NavigationBar),matching:find.text('Notifications'));
    await tester.ensureVisible(tile);await tester.tap(tile);await tester.pumpAndSettle();
    expect(find.text('Recent Activities'),findsOneWidget);
    await tester.tap(find.text('login_success'));await tester.pumpAndSettle();
    await tester.tap(find.text('Delete Selected'));await tester.pumpAndSettle();
    await password(tester,'wrong');
    expect(dismissCalls,0);
    await tester.tap(find.text('Delete Selected'));await tester.pumpAndSettle();
    await password(tester,'mock-only');
    expect(dismissCalls,1);
    expect(audit.length,2);
    expect(find.text('login_success'),findsNothing);
    expect(find.text('profile_updated'),findsOneWidget);
    await tester.tap(find.text('Home'));await tester.pumpAndSettle();
    await tester.tap(tile);await tester.pumpAndSettle();
    expect(find.text('login_success'),findsNothing);
    expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
  for(final isStudent in [true,false]){
    testWidgets('Delete '+(isStudent?'student requires cascade warning':'staff requires permanent-removal warning and confirmation'),(tester)async{
      screen(tester);
      final row={r'$id':'account1','full_name':'Mock Account','roll_number':'st1','employee_id':'sf1','email':'test@example.invalid','department_id':'d1','admission_batch':2024};
      bool deleted=false;
      var deletes=0;
      EduTrackApi.debugRequestOverride=(action,payload)async{
        switch(action){
          case 'admin.departments.list':return {'departments':[{r'$id':'d1','department_code':'CSE','department_name':'CSE','is_active':true}]};
          case 'admin.students.list':return {'students':isStudent&&!deleted?[row]:[]};
          case 'admin.staff.list':return {'staff':!isStudent&&!deleted?[row]:[]};
          case 'admin.batches.list':return {'batches':[{'id':'b1','admissionBatch':2024,'label':'2024-2028','semester':5,'academicYear':'2026-27','studentCount':deleted?0:1,'legacy':false,'unassignedCount':0}]};
          case 'admin.batchClasses.list':return {'classes':[{'id':'class1','className':'CSE A','studentCount':1,'isActive':true}]};
          case 'admin.batchClasses.students':return {'students':deleted?[]:[row]};
          case 'admin.accounts.delete':
            expect(payload,{'role':isStudent?'student':'staff','ids':['account1'],'confirmPassword':'mock-only',if(isStudent)'confirmCascade':true,if(!isStudent)'confirmStaffRemoval':true});
            deletes++;deleted=true;return {'deletedCount':1};
          default:throw StateError('Unexpected fixture route $action');
        }
      };
      await boot(tester);
      await tester.tap(find.text('Departments'));await tester.pumpAndSettle();
      await tester.tap(find.text('CSE'));await tester.pumpAndSettle();
      await tester.tap(find.text(isStudent?'2024-2028':'Staff'));await tester.pumpAndSettle();if(isStudent){await tester.tap(find.text('CSE A'));await tester.pumpAndSettle();}
      final button=find.byTooltip(isStudent?'Delete student':'Delete staff');
      await tester.ensureVisible(button);await tester.tap(button);await tester.pumpAndSettle();
      if(isStudent){
        expect(find.text('Permanently delete students?'),findsOneWidget);
        await tester.tap(find.text('Cancel'));await tester.pumpAndSettle();
        expect(deletes,0);
        await tester.tap(button);await tester.pumpAndSettle();
        await tester.tap(find.text('Continue to Confirm'));await tester.pumpAndSettle();
      }else{
        expect(find.text('Permanently delete staff?'),findsOneWidget);
        await tester.tap(find.text('Cancel'));await tester.pumpAndSettle();
        expect(deletes,0);
        await tester.tap(button);await tester.pumpAndSettle();
        await tester.tap(find.text('Continue to Confirm'));await tester.pumpAndSettle();
      }
      expect(deletes,0);
      await password(tester,'mock-only');
      expect(deletes,1);
      expect(find.text('Mock Account'),findsNothing);
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
}
