import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  testWidgets('Department and batch menus and class edits are server-confirmed and section-scoped',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    final department=<String,dynamic>{r'$id':'d1','department_code':'CSE','department_name':'Computer Science','is_active':true};
    Map<String,dynamic>? batch;
    Map<String,dynamic>? section;
    final calls=<String>[];
    bool blockDepartment=false;
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':return {'departments':[department]};
        case 'admin.students.list':return {'students':[]};
        case 'admin.staff.list':return {'staff':[]};
        case 'admin.registration.capabilities':return {'version':'academic-registration-v1'};
        case 'admin.departments.save':
          expect(payload,{'id':'d1','departmentName':'Computer Engineering','departmentCode':'CSE','description':'','isActive':true,'confirmPassword':'mock-only'});
          department['department_name']='Computer Engineering';calls.add(action);return {};
        case 'admin.departments.remove':
          expect(payload,{'departmentId':'d1','confirm':true,'confirmPassword':'mock-only'});
          if(blockDepartment)throw const EduTrackRequestException('REQUEST_FAILED','Department has students or staff. Remove only an unused department.');
          department['is_active']=false;calls.add(action);return {'removed':true};
        case 'admin.batches.list':return {'batches':batch==null?[]:[batch]};
        case 'admin.batches.save':
          expect(payload['departmentId'],'d1');expect(payload['startYear'],2024);expect(payload['endYear'],batch==null?2028:2029);
          if(batch!=null){expect(payload['id'],'b1');expect(payload['confirmPassword'],'mock-only');}
          batch={'id':'b1','admissionBatch':2024,'startYear':2024,'endYear':payload['endYear'],'label':'2024-'+payload['endYear'].toString(),'studentCount':0,'unassignedCount':0,'legacy':false};
          calls.add(action);return {'batch':batch};
        case 'admin.batches.remove':
          expect(payload,{'batchId':'b1','confirm':true,'confirmPassword':'mock-only'});
          batch=null;calls.add(action);return {};
        case 'admin.batchClasses.list':expect(payload,{'batchId':'b1'});return {'classes':section==null?[]:[section]};
        case 'admin.batchClasses.save':
          expect(payload['batchId'],'b1');expect(payload['className'],section==null?'CSE A':'CSE B');
          if(section!=null){expect(payload['id'],'class1');expect(payload['confirmPassword'],'mock-only');}
          section={'id':'class1','className':payload['className'],'isActive':true,'studentCount':0};calls.add(action);return {'class':section};
        case 'admin.batchClasses.remove':
          expect(payload,{'batchId':'b1','classId':'class1','confirm':true,'confirmPassword':'mock-only'});
          section=null;calls.add(action);return {};
        default:throw StateError('Unexpected fixture $action');
      }
    };
    Future<void> tap(Finder finder) async {await tester.ensureVisible(finder);await tester.tap(finder);await tester.pumpAndSettle();}
    Finder dialogField(int index)=>find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)).at(index);
    Future<void> password()async{await tester.enterText(dialogField(0),'mock-only');if(find.widgetWithText(TextField,'Confirm password').evaluate().isNotEmpty)await tester.enterText(dialogField(1),'mock-only');await tap(find.widgetWithText(FilledButton,'Confirm'));}
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock-only',onLogout:(){})));
    await tester.pumpAndSettle();
    await tap(find.text('Departments'));
    expect(find.byKey(const ValueKey('department-edit-CSE')),findsOneWidget);
    expect(find.byKey(const ValueKey('department-delete-CSE')),findsOneWidget);
    await tap(find.byKey(const ValueKey('department-edit-CSE')));
    await tester.enterText(dialogField(0),'Computer Engineering');
    await tap(find.text('Save Department'));await password();
    expect(department['department_name'],'Computer Engineering');
    await tap(find.text('CSE'));
    await tap(find.text('Add New Batch'));
    await tester.enterText(dialogField(0),'2024');await tester.enterText(dialogField(1),'2028');
    await tap(find.text('Create Batch'));
    await tap(find.text('2024-2028'));
    await tap(find.text('Add Class'));
    await tester.enterText(dialogField(0),'CSE A');
    await tap(find.widgetWithText(FilledButton,'Add Class').last);
    expect(find.text('CSE A'),findsOneWidget);
    await tap(find.byTooltip('Class options'));await tap(find.text('Edit'));await tester.enterText(dialogField(0),'CSE B');await tap(find.text('Save Class'));await password();
    expect(find.text('CSE B'),findsOneWidget);
    await tap(find.byTooltip('Class options'));await tap(find.text('Remove'));await tap(find.widgetWithText(FilledButton,'Remove'));await password();
    expect(find.text('CSE B'),findsNothing);
    await tap(find.byIcon(Icons.arrow_back));
    await tap(find.byTooltip('Batch options'));await tap(find.text('Edit'));
    await tester.enterText(dialogField(1),'2029');await tap(find.text('Save Batch'));await password();
    expect(find.text('2024-2029'),findsOneWidget);
    await tap(find.byTooltip('Batch options'));await tap(find.text('Delete'));
    await tap(find.text('Delete Batch'));await password();
    expect(find.text('2024-2029'),findsNothing);
    await tap(find.byIcon(Icons.arrow_back));
    await tap(find.byKey(const ValueKey('department-delete-CSE')));
    await tap(find.text('Delete Department'));
    expect(find.byType(TextField),findsNWidgets(2));
    expect(tester.widget<TextField>(dialogField(0)).obscureText,isTrue);
    expect(tester.widget<TextField>(dialogField(1)).obscureText,isTrue);
    await tester.enterText(dialogField(0),'mock-only');await tester.enterText(dialogField(1),'mismatch');
    await tap(find.widgetWithText(FilledButton,'Confirm'));
    expect(find.text('Passwords do not match.'),findsOneWidget);
    expect(calls, isNot(contains('admin.departments.remove')));
    blockDepartment=true;await password();
    expect(find.text('CSE'),findsOneWidget);
    expect(find.textContaining('Department CSE not deleted'),findsOneWidget);
    expect(find.textContaining('Remove or reassign linked students and staff'),findsOneWidget);
    await tap(find.text('OK'));
    blockDepartment=false;
    await tap(find.byKey(const ValueKey('department-delete-CSE')));
    await tap(find.text('Delete Department'));await password();
    expect(find.text('CSE'),findsNothing);
    expect(calls,['admin.departments.save','admin.batches.save','admin.batchClasses.save','admin.batchClasses.save','admin.batchClasses.remove','admin.batches.save','admin.batches.remove','admin.departments.remove']);
    expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
