import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  for(final mode in ['success','initial-rotation','profile-failure','recovery']){
    final profileFails=mode=='profile-failure';
    testWidgets('Student identity '+mode+' requires confirmation and displays accurate result',(tester)async{
      tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
      final row=<String,dynamic>{r'$id':'student1','full_name':'Mock Student','roll_number':'st1','email':'old@example.invalid',
        'department_id':'d1','admission_batch':2024,'account_status':'active','phone':'0123','parent_phone':'0456'};
      var identityCalls=0,profileCalls=0;
      EduTrackApi.debugRequestOverride=(action,payload)async{
        switch(action){
          case 'admin.departments.list':return {'departments':[{r'$id':'d1','department_code':'CSE','department_name':'CSE','is_active':true}]};
          case 'admin.students.list':return {'students':[Map<String,dynamic>.from(row)]};
          case 'admin.staff.list':return {'staff':[]};
          case 'admin.batches.list':return {'batches':[{'id':'b1','admissionBatch':2024,'label':'2024-2028','semester':5,'academicYear':'2026-27','studentCount':1,'legacy':false,'unassignedCount':0}]};
          case 'admin.batchClasses.list':return {'classes':[{'id':'class1','className':'CSE A','studentCount':1,'isActive':true}]};
          case 'admin.batchClasses.students':return {'students':[row]};
          case 'admin.registration.capabilities':return {'version':'academic-registration-v1'};
          case 'admin.students.identity.update':
            expect(payload,{'id':'student1','rollNumber':'newid','email':'new@example.invalid','confirmPassword':'mock-only'});
            identityCalls++;
            if(mode=='recovery')return {'student':Map<String,dynamic>.from(row),'changed':false,'requiresRecovery':true};
            row.addAll({'roll_number':'newid','email':'new@example.invalid'});
            return {'student':Map<String,dynamic>.from(row),'changed':true,'sessionsRevoked':1,'initialPasswordUpdated':mode=='initial-rotation'};
          case 'admin.students.save':
            profileCalls++;
            expect(payload['id'],'student1');expect(payload['rollNumber'],'newid');expect(payload['email'],'new@example.invalid');
            if(profileFails)throw StateError('mock profile save unavailable');
            row['full_name']=payload['fullName'];
            return {'student':Map<String,dynamic>.from(row)};
          default:throw StateError('Unexpected mock $action');
        }
      };
      await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock-only',onLogout:(){})));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Departments'));await tester.pumpAndSettle();
      await tester.tap(find.text('CSE'));await tester.pumpAndSettle();
      await tester.tap(find.text('2024-2028'));await tester.pumpAndSettle(); await tester.tap(find.text('CSE A'));await tester.pumpAndSettle();
      Future<void> edit()async{
        await tester.tap(find.byTooltip('Edit student'));await tester.pumpAndSettle();
        final fields=find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField));
        await tester.enterText(fields.at(0),'Updated Name');
        await tester.enterText(fields.at(1),'NewID');
        await tester.enterText(fields.at(2),'New@Example.Invalid');
        await tester.tap(find.text('Save Student'));await tester.pumpAndSettle();
        expect(find.textContaining('personal password stays the same'),findsOneWidget);
      }
      await edit();
      await tester.tap(find.text('Cancel'));await tester.pumpAndSettle();
      expect(identityCalls,0);expect(profileCalls,0);
      expect(find.text('Mock Student'),findsOneWidget);
      await edit();
      await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'mock-only');
      await tester.tap(find.widgetWithText(FilledButton,'Confirm'));await tester.pumpAndSettle();
      expect(identityCalls,1);
      if(mode=='recovery'){
        expect(profileCalls,0);expect(find.textContaining('require account recovery'),findsOneWidget);
      }else{
      expect(profileCalls,1);expect(find.textContaining('newid'),findsWidgets);
      if(profileFails){
        expect(find.text('Mock Student'),findsOneWidget);
        expect(find.textContaining('remaining student details were not saved'),findsOneWidget);
      }else{
        expect(find.text('Updated Name'),findsOneWidget);
        expect(find.textContaining(mode=='initial-rotation'?'new Student ID is the initial password':'existing password is unchanged'),findsOneWidget);
      }
      }
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
}
