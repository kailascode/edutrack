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
  testWidgets('Staff My Class is view-only and bottom tabs replace duplicate tiles',(tester)async{
    screen(tester);
    final calls=<String>[];
    final row={'id':'cls','className':'CSE A','classCode':'CSEA','departmentName':'CSE','academicYear':'2024-2028',
      'students':[{'id':'s1','fullName':'Fixture Student','rollNumber':'S01','accountStatus':'active','admissionBatch':2024,'email':'fixture@example.invalid','phone':'000','parentPhone':'000'}],
      'subjects':[{'id':'sub','name':'Physics'}]};
    EduTrackApi.debugRequestOverride=(action,payload)async{
      calls.add(action);
      switch(action){
        case 'staff.classes.list':return {'classes':[row]};
        case 'staff.assignments.list':return {'assignments':[]};
        case 'staff.notices.list':return {'notices':[]};
        case 'staff.materials.list':return {'materials':[]};
        case 'notifications.list':return {'notifications':[]};
        default:throw StateError('Unexpected mock $action');
      }
    };
    await tester.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'mock',initialPassword:'mock',onPasswordChanged:(_){},onLogout:(){})));
    await tester.pumpAndSettle();
    for(final label in ['Materials','Study Materials','Notifications','Settings']){
      expect(find.descendant(of:find.byType(GridView),matching:find.text(label)),findsNothing);
    }
    for(final label in ['Study Materials','Notifications','Settings']){
      expect(find.descendant(of:find.byType(NavigationBar),matching:find.text(label)),findsOneWidget);
    }
    await tester.tap(find.text('My Class'));await tester.pumpAndSettle();
    expect(find.text('Add Class'),findsNothing);
    expect(find.byTooltip('Class options'),findsNothing);
    await tester.tap(find.text('Class CSE A'));await tester.pumpAndSettle();
    expect(find.text('Export Attendance'),findsOneWidget);
    expect(find.text('Physics'),findsOneWidget);
    expect(find.text('Add'),findsNothing);
    await tester.ensureVisible(find.text('Fixture Student'));
    await tester.tap(find.text('Fixture Student'));await tester.pumpAndSettle();
    expect(find.text('fixture@example.invalid'),findsOneWidget);
    expect(find.text('Edit'),findsNothing);
    expect(find.text('Remove'),findsNothing);
    expect(calls.any((a)=>a=='staff.classes.select'||a=='staff.classes.remove'),isFalse);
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
