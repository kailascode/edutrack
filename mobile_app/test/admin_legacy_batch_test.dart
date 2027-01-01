import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  for(final failFirstClass in [false,true]){
    testWidgets(failFirstClass?'Legacy class failure after batch registration retries without duplicate setup':'Legacy Classes opens list directly; Add Class registers once using fixed start year',(tester)async{
      tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
      final legacy={'id':null,'admissionBatch':2024,'label':'2024','studentCount':2,'unassignedCount':2,'legacy':true};
      final canonical={'id':'canonical-batch','admissionBatch':2024,'startYear':2024,'endYear':2029,'label':'2024-2029','studentCount':2,'unassignedCount':2,'legacy':false};
      bool registered=false,created=false;
      var saves=0,classRequests=0,classSaves=0,removeRequests=0;
      EduTrackApi.debugRequestOverride=(action,payload)async{
        switch(action){
          case 'admin.departments.list':return {'departments':[{r'$id':'d1','department_code':'CSE','department_name':'CSE','is_active':true}]};
          case 'admin.students.list':return {'students':[for(final n in [1,2]){r'$id':'s'+n.toString(),'full_name':'Mock '+n.toString(),'roll_number':'st'+n.toString(),'department_id':'d1','admission_batch':2024}]};
          case 'admin.staff.list':return {'staff':[]};
          case 'admin.batches.list':return {'batches':[legacy]}; // Simulate eventually consistent stale list.
          case 'admin.batches.save':
            expect(payload,{'departmentId':'d1','startYear':2024,'endYear':2029});
            registered=true;saves++;return {'batch':canonical};
          case 'admin.batches.remove':removeRequests++;throw StateError('No inferred batch must be deleted');
          case 'admin.batchClasses.list':
            expect(payload,{'batchId':'canonical-batch'});classRequests++;
            return {'classes':created?[{'id':'class1','className':'CSE B','isActive':true,'studentCount':0}]:[]};
          case 'admin.batchClasses.save':
            expect(payload,{'batchId':'canonical-batch','className':'CSE B'});classSaves++;
            if(failFirstClass && classSaves==1)throw StateError('fixture class save failed');
            created=true;return {'class':{'id':'class1'}};
          default:throw StateError('Unexpected fixture $action');
        }
      };
      Future<void> tap(Finder finder)async{await tester.ensureVisible(finder);await tester.tap(finder);await tester.pumpAndSettle();}
      await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock-only',onLogout:(){})));
      await tester.pumpAndSettle();
      await tap(find.text('Departments'));await tap(find.text('CSE'));
      await tap(find.byTooltip('Batch options'));expect(find.text('Edit Batch'),findsOneWidget);expect(find.text('Delete Batch'),findsOneWidget);
      await tap(find.text('Delete Batch'));expect(find.text('Cannot delete batch'),findsOneWidget);expect(removeRequests,0);
      await tap(find.text('OK'));
      await tap(find.byTooltip('Batch options'));await tap(find.text('Edit Batch'));
      expect(find.text('Edit Academic Batch'),findsOneWidget);
      await tap(find.text('Cancel'));expect(saves,0);
      await tap(find.text('Classes'));
      expect(find.text('Edit Academic Batch'),findsNothing);
      expect(find.text('No classes in this batch.'),findsOneWidget);
      expect(find.text('Add Class'),findsOneWidget);
      expect(saves,0);expect(classRequests,0);
      await tap(find.text('Add Class'));
      final fields=find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField));
      expect(fields,findsNWidgets(3));
      expect(tester.widget<TextField>(fields.at(1)).readOnly,isTrue);
      expect(tester.widget<TextField>(fields.at(1)).controller?.text,'2024');
      expect(tester.widget<TextField>(fields.at(2)).controller?.text,'2028');
      await tester.enterText(fields.at(0),'CSE B');await tester.enterText(fields.at(2),'2029');
      await tap(find.descendant(of:find.byType(AlertDialog),matching:find.widgetWithText(FilledButton,'Add Class')));
      expect(registered,isTrue);expect(saves,1);expect(classRequests,1);expect(removeRequests,0);
      if(failFirstClass){
        expect(find.textContaining('Batch saved, but class creation was not completed'),findsOneWidget);
        await tap(find.widgetWithText(FilledButton,'Add Class'));
        expect(fields,findsOneWidget);
        await tester.enterText(fields,'CSE B');
        await tap(find.descendant(of:find.byType(AlertDialog),matching:find.widgetWithText(FilledButton,'Add Class')));
        expect(saves,1);expect(classSaves,2);expect(classRequests,2);
      }
      expect(find.text('CSE B'),findsOneWidget);
      expect(find.text('Add Class'),findsOneWidget);
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
}
