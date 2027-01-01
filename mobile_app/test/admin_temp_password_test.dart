import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';
void main() {
  tearDown(() { EduTrackApi.debugRequestOverride = null; });
  for(final role in ['student','staff']){
    testWidgets('Admin mobile secure temporary password for $role', (tester) async {
      tester.view.physicalSize=const Size(430,1000); tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize); addTearDown(tester.view.resetDevicePixelRatio);
      var issued=0;
      EduTrackApi.debugRequestOverride=(action,payload) async {
        switch(action){
          case 'admin.departments.list': return {'departments':[{r'$id':'mock-dept','department_code':'CSE','department_name':'Computer Science','is_active':true}]};
          case 'admin.students.list': return {'students':[{r'$id':'mock-student','full_name':'Mock Student','roll_number':'mock01','email':'student@example.invalid','department_id':'mock-dept','admission_batch':2024,'account_status':'active'}]};
          case 'admin.batches.list':return {'batches':[{'id':'mock-batch','admissionBatch':2024,'label':'2024-2028','semester':5,'academicYear':'2026-27','studentCount':1,'unassignedCount':0,'legacy':false}]};
          case 'admin.batchClasses.list':return {'classes':[{'id':'class1','className':'CSE A','studentCount':1,'isActive':true}]};
          case 'admin.batchClasses.students':return {'students':[{r'$id':'mock-student'}]};
          case 'admin.staff.list': return {'staff':[{r'$id':'mock-staff','full_name':'Mock Staff','employee_id':'mock02','email':'staff@example.invalid','department_id':'mock-dept','account_status':'active'}]};
          case 'admin.accounts.generateTempPassword':
            expect(payload,{'role':role,'id':'mock-$role'}); issued++;
            return {'role':role,'loginId':role=='student'?'mock01':'mock02','name':'Mock account','temporaryPassword':'OnlyTest123!','expiresAt':DateTime.now().add(const Duration(minutes:5)).toUtc().toIso8601String()};
          default: throw StateError('Unexpected mock route $action');
        }
      };
      await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'fixture',initialPassword:'mock-only',onLogout:(){})));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Departments')); await tester.pumpAndSettle();
      await tester.tap(find.text('CSE')); await tester.pumpAndSettle();
      if(role=='staff'){await tester.tap(find.text('Staff')); await tester.pumpAndSettle();}
      if(role=='student'){
        await tester.tap(find.text('2024-2028')); await tester.pumpAndSettle(); await tester.tap(find.text('CSE A'));await tester.pumpAndSettle();
        final button=find.byTooltip('Generate 5-minute password'); await tester.ensureVisible(button); await tester.tap(button); await tester.pumpAndSettle();
      }else{
        await tester.tap(find.byTooltip('Edit staff')); await tester.pumpAndSettle();
        final button=find.text('Generate Temporary Password'); await tester.ensureVisible(button); await tester.tap(button); await tester.pumpAndSettle();
      }
      expect(issued,1);
      expect(find.text('OnlyTest123!'),findsWidgets);
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
}