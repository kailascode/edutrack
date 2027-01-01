import 'package:excel/excel.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/attendance_excel.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/staff_workspace.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  void screen(WidgetTester tester){
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
  }
  test('Attendance export preserves roll IDs, numeric percentages and blank missing subject cells',(){
    final bytes=buildAttendanceExcel({
      'subjects':[{'subjectId':'math','subjectCode':'M','subjectName':'Math'},{'subjectId':'science','subjectCode':'S','subjectName':'Science'}],
      'rows':[{'studentName':'Fake One','rollNumber':'0010','subjectStats':[{'subjectId':'math','percentage':75},{'subjectId':'science','percentage':null}],'overall':{'percentage':75}}],
    });
    final rows=Excel.decodeBytes(bytes)['Attendance'].rows;
    expect(rows.length,2);
    expect(rows[1][0]?.value,TextCellValue('Fake One'));
    expect(rows[1][1]?.value,TextCellValue('0010'));
    expect(rows[1][2]?.value,anyOf(DoubleCellValue(75),IntCellValue(75)));
    expect(rows[1][3]?.value,isNull);
    expect(rows[1][4]?.value,anyOf(DoubleCellValue(75),IntCellValue(75)));
  });
  testWidgets('Admin opens department directly into real batches and scoped roster',(tester)async{
    screen(tester);
    var rosterCalls=0;
    final batch={'id':'batch1','departmentId':'d1','admissionBatch':2024,'label':'2024-2028','academicYear':'2026-27','semester':5,'studentCount':1,'unassignedCount':0,'legacy':false};
    final one={r'$id':'student1','full_name':'Matching Student','roll_number':'one','email':'one@example.invalid','department_id':'d1','admission_batch':2024};
    final two={r'$id':'student2','full_name':'Other Student','roll_number':'two','email':'two@example.invalid','department_id':'d1','admission_batch':2025};
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':return {'departments':[{r'$id':'d1','department_code':'CSE','department_name':'CSE','is_active':true}]};
        case 'admin.students.list':return {'students':[one,two]};
        case 'admin.staff.list':return {'staff':[]};
        case 'admin.batches.list':expect(payload,{'departmentId':'d1'});return {'batches':[batch]};
        case 'admin.batchClasses.list':return {'classes':[{'id':'class1','className':'CSE A','studentCount':1,'isActive':true}]};
          case 'admin.batchClasses.students':
          expect(payload,{'batchId':'batch1','classId':'class1'});rosterCalls++;return {'students':[one],'batch':batch};
        default:throw StateError('Unexpected mock $action');
      }
    };
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock',onLogout:(){})));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Departments'));await tester.pumpAndSettle();
    await tester.tap(find.text('CSE'));await tester.pumpAndSettle();
    expect(find.text('Add New Batch'),findsOneWidget);
    await tester.tap(find.text('2024-2028'));await tester.pumpAndSettle(); await tester.tap(find.text('CSE A'));await tester.pumpAndSettle();
    expect(find.text('Matching Student'),findsOneWidget);
    expect(find.text('Other Student'),findsNothing);
    expect(rosterCalls,1);
    expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
  testWidgets('Staff can add another department class, then remove only own link',(tester)async{
    screen(tester);
    bool selected=false;
    final row={'id':'foreign','className':'Civil 2024','classCode':'CIV24','departmentName':'Civil','departmentCode':'CE','academicYear':'2024-2028','batchId':'batch-ce-2024','semester':5,'students':[],'subjects':[]};
    var catalogCalls=0;
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'staff.classes.list':return {'classes':selected?[row]:[]};
        case 'staff.assignments.list':return {'assignments':[]};
        case 'staff.notices.list':return {'notices':[]};
        case 'staff.materials.list':return {'materials':[]};
        case 'notifications.list':return {'notifications':[]};
        case 'staff.classes.catalog':
          catalogCalls++;
          return {'classes':[
            {...row,'selected':selected},
            {'id':'cse-class','className':'CSE A','classCode':'CSE-A','departmentName':'Computer Science','departmentCode':'CSE','academicYear':'2024-2028','batchId':'batch-cse','selected':false},
            {'id':'other-batch','className':'Civil 2023','classCode':'CE23','departmentName':'Civil','departmentCode':'CE','academicYear':'2023-2027','batchId':'batch-ce-2023','selected':false},
            if(catalogCalls>1){'id':'new-class','className':'New Civil Class','classCode':'CE24B','departmentName':'Civil','departmentCode':'CE','academicYear':'2024-2028','batchId':'batch-ce-2024','selected':false},
          ]};
        case 'staff.classes.select':expect(payload,{'classId':'foreign'});selected=true;return {};
        case 'staff.classes.remove':expect(payload,{'classId':'foreign'});selected=false;return {};
        default:throw StateError('Unexpected mock $action');
      }
    };
    await tester.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'mock',initialPassword:'mock',onPasswordChanged:(_){},onLogout:(){})));
    await tester.pumpAndSettle();
    await tester.tap(find.text('My Class'));await tester.pumpAndSettle();
    await tester.tap(find.text('Add Class'));await tester.pumpAndSettle();
    expect(find.text('Civil 2024'),findsNothing);
    Future<void> selectDropdown(String key,String label)async{
      await tester.tap(find.byKey(Key(key)));await tester.pumpAndSettle();
      await tester.tap(find.text(label).last);await tester.pumpAndSettle();
    }
    await selectDropdown('staff-catalog-department','Civil (CE)');
    await selectDropdown('staff-catalog-batch','2023-2027');
    expect(find.text('Civil 2023'),findsOneWidget);
    expect(find.text('Civil 2024'),findsNothing);
    await selectDropdown('staff-catalog-department','Computer Science (CSE)');
    expect(find.text('Civil 2023'),findsNothing);
    expect(find.text('CSE A'),findsNothing);
    await selectDropdown('staff-catalog-batch','2024-2028');
    expect(find.text('CSE A'),findsOneWidget);
    await selectDropdown('staff-catalog-department','Civil (CE)');
    await selectDropdown('staff-catalog-batch','2024-2028');
    expect(find.text('CSE A'),findsNothing);
    expect(find.text('Civil 2023'),findsNothing);
    expect(find.text('New Civil Class'),findsNothing);
    await tester.tap(find.text('Refresh Classes'));await tester.pumpAndSettle();
    expect(find.text('New Civil Class'),findsOneWidget);
    await tester.tap(find.text('Civil 2024'));await tester.pumpAndSettle();
    expect(selected,isTrue);
    expect(find.text('Class Civil 2024'),findsOneWidget);
    await tester.tap(find.text('Add Class'));await tester.pumpAndSettle();
    await selectDropdown('staff-catalog-department','Civil (CE) (1 added)');
    await selectDropdown('staff-catalog-batch','2024-2028 (1 added)');
    expect(find.textContaining('Added to My Classes'),findsOneWidget);
    await tester.tap(find.text('Cancel'));await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Class options'));await tester.pumpAndSettle();
    await tester.tap(find.text('Remove class'));await tester.pumpAndSettle();
    await tester.tap(find.text('Remove'));await tester.pumpAndSettle();
    expect(selected,isFalse);
    expect(find.text('Class Civil 2024'),findsNothing);
    expect(tester.takeException(),isNull);
  });
  testWidgets('Staff creates a shared subject and uses returned ID for attendance',(tester)async{
    screen(tester);
    bool created=false;
    String? loadedSubject;
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'staff.classes.list':return {'classes':[{'id':'cls','className':'Fixture Class','classCode':'FC','departmentName':'Civil','academicYear':'2026-27','students':[],
          'subjects':created?[{'id':'sub','name':'Physics'}]:[]}]};
        case 'staff.assignments.list':return {'assignments':[]};
        case 'staff.notices.list':return {'notices':[]};
        case 'staff.materials.list':return {'materials':[]};
        case 'notifications.list':return {'notifications':[]};
        case 'staff.subjects.catalog':expect(payload,{'classId':'cls'});return {'subjects':created?[{'id':'sub','name':'Physics','code':'PH','selected':true}]:[]};
        case 'staff.subjects.create':
          expect(payload,{'classId':'cls','subjectName':'Physics','subjectCode':'PH'});
          created=true;return {'subject':{'id':'sub','name':'Physics','code':'PH','selected':true}};
        case 'staff.attendance.get':loadedSubject=payload['subjectId'] as String;return {'records':[]};
        default:throw StateError('Unexpected mock $action');
      }
    };
    await tester.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'mock',initialPassword:'mock',onPasswordChanged:(_){},onLogout:(){})));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Attendance'));await tester.pumpAndSettle();
    await tester.tap(find.text('Fixture Class'));await tester.pumpAndSettle();
    await tester.tap(find.text('Add Subject'));await tester.pumpAndSettle();
    await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)).at(0),'Physics');
    await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)).at(1),'PH');
    await tester.tap(find.text('Create Subject'));await tester.pumpAndSettle();
    expect(created,isTrue);
    expect(loadedSubject,'sub');
    expect(find.text('Choose / Add Subject'),findsOneWidget);
    expect(tester.takeException(),isNull);
  });
}
