import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  for(final mode in ['success','initial-rotation','profile-failure','recovery']){
    testWidgets('Staff identity update '+mode+' verifies current password and preserves actual account IDs',(tester)async{
      tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
      final row=<String,dynamic>{r'$id':'staff1','full_name':'Mock Staff','employee_id':'sf1','email':'old@example.invalid',
        'department_id':'d1','account_status':'active','designation':'Assistant','phone':'0123'};
      var identityCalls=0,profileCalls=0;
      EduTrackApi.debugRequestOverride=(action,payload)async{
        switch(action){
          case 'admin.departments.list':return {'departments':[{r'$id':'d1','department_code':'CSE','department_name':'CSE','is_active':true}]};
          case 'admin.students.list':return {'students':[]};
          case 'admin.staff.list':return {'staff':[Map<String,dynamic>.from(row)]};
          case 'admin.batches.list':return {'batches':[]};
          case 'admin.registration.capabilities':return {'version':'academic-registration-v1'};
          case 'admin.staff.identity.update':
            expect(payload,{'id':'staff1','employeeId':'newstaff','email':'staffnew@example.invalid','confirmPassword':'mock-only'});
            identityCalls++;
            if(mode=='recovery')return {'staff':Map<String,dynamic>.from(row),'changed':false,'requiresRecovery':true,'sessionsRevoked':0};
            row.addAll({'employee_id':'newstaff','email':'staffnew@example.invalid'});
            return {'staff':Map<String,dynamic>.from(row),'changed':true,'sessionsRevoked':1,'initialPasswordUpdated':mode=='initial-rotation'};
          case 'admin.staff.save':
            profileCalls++;
            expect(payload['id'],'staff1');expect(payload['employeeId'],'newstaff');expect(payload['email'],'staffnew@example.invalid');
            if(mode=='profile-failure')throw StateError('mock profile save unavailable');
            row['full_name']=payload['fullName'];
            return {'staff':Map<String,dynamic>.from(row)};
          default:throw StateError('Unexpected mock $action');
        }
      };
      Future<void> tap(Finder f)async{await tester.ensureVisible(f);await tester.tap(f);await tester.pumpAndSettle();}
      await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock-only',onLogout:(){})));
      await tester.pumpAndSettle();
      await tap(find.text('Departments'));await tap(find.text('CSE'));await tap(find.text('Staff'));
      Future<void> edit()async{
        await tap(find.byTooltip('Edit staff'));
        final fields=find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField));
        await tester.enterText(fields.at(0),'Updated Staff');
        await tester.enterText(fields.at(1),'NewStaff');
        await tester.enterText(fields.at(2),'StaffNew@Example.Invalid');
        await tap(find.text('Save Staff'));
        expect(find.textContaining('personal password stays the same'),findsOneWidget);
      }
      await edit();await tap(find.text('Cancel'));
      expect(identityCalls,0);expect(profileCalls,0);
      await edit();
      await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'mock-only');
      await tap(find.widgetWithText(FilledButton,'Confirm'));
      expect(identityCalls,1);
      if(mode=='recovery'){
        expect(profileCalls,0);
        expect(find.textContaining('require account recovery'),findsOneWidget);
      }else{
        expect(profileCalls,1);
        expect(find.textContaining('newstaff'),findsWidgets);
        if(mode=='profile-failure'){
          expect(find.text('Mock Staff'),findsOneWidget);
          expect(find.textContaining('remaining staff details were not saved'),findsOneWidget);
        }else{
          expect(find.text('Updated Staff'),findsOneWidget);
          expect(find.textContaining(mode=='initial-rotation'?'new Staff ID is the initial password':'existing password is unchanged'),findsOneWidget);
        }
      }
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
}
