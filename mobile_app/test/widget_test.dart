import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';
import 'package:excel/excel.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/main.dart';
import 'package:mobile_app/staff_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';

void main() {
  tearDown(() { EduTrackApi.debugRequestOverride = null; });
  testWidgets('Original EduTrack sign in and required fields', (tester) async {
    await tester.pumpWidget(const EduTrackApp(restoreOnStart:false));
    expect(find.text('EduTrack'), findsOneWidget);
    expect(find.text('Smart Academic Management System'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
    expect(find.byIcon(Icons.school), findsOneWidget);
    await tester.tap(find.text('Sign In'));
    await tester.pumpAndSettle();
    expect(find.text('Please enter User ID and Password.'), findsOneWidget);
  });
  testWidgets('Student real data rows render in original assignment page', (tester) async {
    EduTrackApi.debugRequestOverride = (action,payload) async {
      switch(action){
        case 'student.dashboard': return {'summary':{'upcomingAssignment':{r'$id':'a1','title':'Fixture assignment','due_date':'2099-12-01T12:00:00Z'}}};
        case 'student.attendance.get': return {'records':[], 'subjectStats':[]};
        case 'student.assignments.list': return {'pending':[{r'$id':'a1','title':'Fixture assignment','description':'Mock only','subjectName':'Programming','due_date':'2099-12-01T12:00:00Z','attachments':[]}],'submitted':[],'graded':[]};
        case 'student.notices.list': return {'notices':[]};
        case 'student.materials.list': return {'materials':[],'subjects':[]};
        case 'notifications.list': return {'notifications':[]};
        default: throw StateError('Unexpected mock route $action');
      }
    };
    await tester.pumpWidget(const MaterialApp(home:DashboardScreen(role:'Student')));
    await tester.pumpAndSettle();
    expect(find.text('Fixture assignment'), findsOneWidget);
    await tester.ensureVisible(find.text('Assignments'));
    await tester.tap(find.text('Assignments'));
    await tester.pumpAndSettle();
    expect(find.text('Fixture assignment'), findsOneWidget);
    expect(find.textContaining('Programming'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('Staff shows only backend assigned class', (tester) async {
    EduTrackApi.debugRequestOverride=(action,payload) async {
      switch(action){
        case 'staff.classes.list':return {'classes':[{'id':'cls1','className':'Fixture class','classCode':'FIX','departmentName':'Computer Science','academicYear':'2027','subjects':[{'id':'s1','name':'Programming'}],'students':[{'id':'stu','fullName':'Fixture student','rollNumber':'00001','email':'fixture@example.invalid','phone':'01234','parentPhone':'01235','admissionBatch':2024,'accountStatus':'active'}]}]};
        case 'staff.assignments.list':return {'assignments':[]};
        case 'staff.notices.list':return {'notices':[]};
        case 'staff.materials.list':return {'materials':[]};
        case 'notifications.list':return {'notifications':[]};
        default:throw StateError('Unexpected mock route $action');
      }
    };
    await tester.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'fixture',initialPassword:'not-a-live-password',onPasswordChanged:(_){},onLogout:(){})));
    await tester.pumpAndSettle();
    expect(find.text('Quick Access'),findsOneWidget);
    await tester.ensureVisible(find.text('My Class'));
    await tester.tap(find.text('My Class'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Fixture class'), findsWidgets);
    expect(tester.takeException(),isNull);
  });
  testWidgets('Staff selects exact subject and saves attendance to backend', (tester) async {
    tester.view.physicalSize=const Size(430,1000); tester.view.devicePixelRatio=1; addTearDown(tester.view.resetPhysicalSize); addTearDown(tester.view.resetDevicePixelRatio);
    Map<String,dynamic>? saved;
    EduTrackApi.debugRequestOverride=(action,payload) async {
      switch(action){
        case 'staff.classes.list':return {'classes':[{'id':'cls1','className':'Fixture class','classCode':'FIX','departmentName':'Computer Science','academicYear':'2027','subjects':[{'id':'s1','name':'Programming'},{'id':'s2','name':'Databases'}],'students':[{'id':'stu','fullName':'Fixture student','rollNumber':'00001','email':'fixture@example.invalid','phone':'01234','parentPhone':'01235','admissionBatch':2024,'accountStatus':'active'}]}]};
        case 'staff.assignments.list':return {'assignments':[]};
        case 'staff.notices.list':return {'notices':[]};
        case 'staff.materials.list':return {'materials':[]};
        case 'notifications.list':return {'notifications':[]};
        case 'staff.subjects.catalog':return {'subjects':[{'id':'s1','name':'Programming','code':'P','selected':true},{'id':'s2','name':'Databases','code':'D','selected':true}]};
        case 'staff.subjects.select':expect(payload,{'classId':'cls1','subjectId':'s2'});return {};
        case 'staff.attendance.get': expect(payload['subjectId'],'s2');return {'records':[]};
        case 'staff.attendance.save': saved=Map<String,dynamic>.from(payload);return {'savedCount':1};
        default:throw StateError('Unexpected mock route $action');
      }
    };
    await tester.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'fixture',initialPassword:'not-a-live-password',onPasswordChanged:(_){},onLogout:(){})));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Attendance')); await tester.pumpAndSettle();
    await tester.tap(find.text('Attendance')); await tester.pumpAndSettle();
    await tester.tap(find.text('Fixture class')); await tester.pumpAndSettle();
    expect(find.text('Choose subject'),findsOneWidget);
    await tester.tap(find.text('Databases')); await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('P'));await tester.tap(find.text('P'));await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Save Attendance'));await tester.tap(find.text('Save Attendance'));await tester.pumpAndSettle();
    expect(saved?['classId'],'cls1');expect(saved?['subjectId'],'s2');
    expect(saved?['entries'],[{'studentId':'stu','status':'present'}]);expect(tester.takeException(),isNull);
  });
  testWidgets('Student submission sends correct assignment ID and text', (tester) async {
    Map<String,dynamic>? submitted;
    final assignment={r'$id':'a1','title':'Fixture assignment','description':'Mock only','subjectName':'Programming','due_date':'2099-12-01T12:00:00Z','attachments':[]};
    EduTrackApi.debugRequestOverride=(action,payload) async {
      switch(action){
        case 'student.dashboard':return {'summary':{'upcomingAssignment':submitted==null?assignment:null}};
        case 'student.attendance.get':return {'records':[],'subjectStats':[]};
        case 'student.assignments.list':return {'pending':submitted==null?[assignment]:[],'submitted':submitted==null?[]:[{...assignment,'submission':{'submission_status':'submitted'}}],'graded':[]};
        case 'student.notices.list':return {'notices':[]};
        case 'student.materials.list':return {'materials':[],'subjects':[]};
        case 'notifications.list':return {'notifications':[]};
        case 'student.assignments.submit':submitted=Map<String,dynamic>.from(payload);return {'submission':{r'$id':'sub'}};
        default:throw StateError('Unexpected mock route $action');
      }
    };
    await tester.pumpWidget(const MaterialApp(home:DashboardScreen(role:'Student')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Assignments'));await tester.tap(find.text('Assignments'));await tester.pumpAndSettle();
    await tester.tap(find.text('Fixture assignment'));await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField),'Fixture submission');
    await tester.tap(find.text('Submit'));await tester.pumpAndSettle(); await tester.pump(const Duration(milliseconds:400)); await tester.pumpAndSettle();
    expect(submitted?['assignmentId'],'a1');expect(submitted?['submissionText'],'Fixture submission');expect(submitted?['hasFile'],false);
    expect(find.textContaining('submitted'),findsWidgets);expect(tester.takeException(),isNull);
  });
  for (final isStaff in [true,false]) {
    testWidgets('Admin manual ${isStaff ? 'staff' : 'student'} registration sends real IDs and refreshes', (tester) async {
      tester.view.physicalSize=const Size(430,1000); tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize); addTearDown(tester.view.resetDevicePixelRatio);
      Map<String,dynamic>? saved;
      final staffRows=<Map<String,dynamic>>[];
      final studentRows=<Map<String,dynamic>>[]; final batchRows=<Map<String,dynamic>>[];
      EduTrackApi.debugRequestOverride=(action,payload) async {
        switch(action) {
          case 'admin.departments.list': return {'departments':[{r'$id':'dept-cse','department_code':'CSE','department_name':'Computer Science','is_active':true}]};
          case 'admin.students.list': return {'students':studentRows};
          case 'admin.batches.list': return {'batches':batchRows};
          case 'admin.batchClasses.list':return {'classes':[{'id':'class1','className':'CSE A','studentCount':1,'isActive':true}]};
          case 'admin.batchClasses.students':return {'students':studentRows};
          case 'admin.batches.save':
            batchRows.add({'id':'fixture-batch','departmentId':payload['departmentId'],'admissionBatch':payload['startYear'],'label':payload['startYear'].toString()+'-'+payload['endYear'].toString(),'startYear':payload['startYear'],'endYear':payload['endYear'],'studentCount':0,'unassignedCount':0,'legacy':false});
            return {'batch':batchRows.last};
          case 'admin.staff.list': return {'staff':staffRows};
          case 'admin.registration.capabilities': return {'version':'academic-registration-v1'};
          case 'admin.staff.save':
            saved=Map<String,dynamic>.from(payload);
            staffRows.add({r'$id':'fixture-staff','full_name':payload['fullName'],'employee_id':payload['employeeId'],'email':payload['email'],'department_id':payload['departmentId'],'phone':payload['phone']});
            return {'staff':staffRows.last};
          case 'admin.students.save':
            saved=Map<String,dynamic>.from(payload);
            studentRows.add({r'$id':'fixture-student','full_name':payload['fullName'],'roll_number':payload['rollNumber'],'email':payload['email'],'department_id':payload['departmentId'],'admission_batch':payload['admissionBatch'],'phone':payload['phone'],'parent_phone':payload['parentPhone']});
            return {'student':studentRows.last};
          default: throw StateError('Unexpected mock route $action');
        }
      };
      await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'fixture',initialPassword:'not-live',onLogout:(){})));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Departments')); await tester.pumpAndSettle();
      await tester.tap(find.text('CSE')); await tester.pumpAndSettle();
      if(isStaff){await tester.tap(find.text('Staff')); await tester.pumpAndSettle();}
      if(!isStaff) {
        await tester.tap(find.text('Add New Batch')); await tester.pumpAndSettle();
        await tester.enterText(find.byType(TextField).first,'2025'); await tester.enterText(find.byType(TextField).at(1),'2029'); await tester.pumpAndSettle(); await tester.tap(find.text('Create Batch')); await tester.pumpAndSettle();
        await tester.tap(find.text('2025-2029')); await tester.pumpAndSettle();await tester.tap(find.text('CSE A'));await tester.pumpAndSettle();
      }
      await tester.tap(find.text(isStaff?'Add Staff':'Add Student')); await tester.pumpAndSettle();
      final fields=find.byType(TextField);
      await tester.enterText(fields.at(0),'Mock person');
      await tester.enterText(fields.at(1),'001');
      await tester.enterText(fields.at(2),'person@example.invalid');
      await tester.enterText(fields.at(3),'0123456789');
      if(!isStaff) await tester.enterText(fields.at(4),'0234567890');
      await tester.pumpAndSettle();
      final save=find.text(isStaff?'Save Staff':'Save Student');
      await tester.ensureVisible(save); await tester.tap(save); await tester.pumpAndSettle();
      expect(saved?['departmentId'],'dept-cse');
      expect(saved?[isStaff?'employeeId':'rollNumber'],'001');
      expect(saved?['email'],'person@example.invalid');
      if(!isStaff) expect(saved?['admissionBatch'],2025);
      expect(find.textContaining('Mock person'),findsWidgets);
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
  for(final local in [false,true]){
    testWidgets('Admin '+(local?'class-local':'Quick Access')+' Excel import sends exact class and preserves leading zeros',(tester)async{
      final workbook=Excel.createExcel();
      final sheet=workbook[workbook.getDefaultSheet()!];
      void row(List<String> values)=>sheet.appendRow(values.map((v)=>TextCellValue(v)).toList());
      row(['Student Name','Student ID','Email','Phone','Parent Phone','Department Name','Admission Year']);
      row(['Mock Student','000123','sample@example.invalid','0123456789','0234567890','Computer Science','2024']);
      row(['Duplicate','000123','different@example.invalid','0123456789','','CSE','2024']);
      row(['Invalid','000456','invalid@example.invalid','01234','','UNKNOWN','2024']);
      final originalPicker=FilePickerPlatform.instance;
      final picker=_FixturePicker(_FixtureExcelFile(Uint8List.fromList(workbook.encode()!)));
      FilePickerPlatform.instance=picker;
      addTearDown(()=>FilePickerPlatform.instance=originalPicker);
      List<dynamic>? imported;
      EduTrackApi.debugRequestOverride=(action,payload) async {
        switch(action){
          case 'admin.departments.list':return {'departments':[{r'$id':'dept-cse','department_code':'CSE','department_name':'Computer Science','is_active':true}]};
          case 'admin.students.list':return {'students':[]};
          case 'admin.staff.list':return {'staff':[]};
          case 'admin.batches.list':
            expect(payload,{'departmentId':'dept-cse'});
            return {'batches':[{'id':'b1','admissionBatch':2024,'label':'2024-2028','legacy':false,'isActive':true,'studentCount':0,'unassignedCount':0},{'id':null,'admissionBatch':2022,'label':'2022','legacy':true,'studentCount':2}]};
          case 'admin.batchClasses.list':
            expect(payload,{'batchId':'b1'});
            return {'classes':[{'id':'cls001','className':'CSE A','isActive':true,'studentCount':0},{'id':'inactive','className':'Inactive class','isActive':false,'studentCount':0}]};
          case 'admin.batchClasses.students':return {'students':[]};
          case 'admin.students.import':imported=payload['students'] as List;return {'createdCount':1,'skippedCount':0};
          default:throw StateError('Unexpected mock route $action');
        }
      };
      tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
      Future<void> tap(Finder f) async {
        await tester.ensureVisible(f);
        // The real background Excel isolate is not controlled by the fake test clock.
        await tester.runAsync(() async {
          await tester.tap(f);
          await tester.pump();
          for (var n=0; n<100 && picker.calls>0 && imported==null && find.text('Excel Import Preview').evaluate().isEmpty; n++) {
            await Future<void>.delayed(const Duration(milliseconds: 25));
            await tester.pump();
          }
        });
        await tester.pumpAndSettle();
      }
      await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'fixture',initialPassword:'not-live',onLogout:(){})));
      await tester.pumpAndSettle();
      if(local){
        await tap(find.text('Departments'));await tap(find.text('CSE'));await tap(find.text('2024-2028'));await tap(find.text('CSE A'));
        await tap(find.text('Import Students from Excel'));
      }else{
        await tap(find.text('Upload Student Data'));
        expect(find.text('Excel import destination'),findsOneWidget);
        expect(picker.calls,0);
        await tap(find.byKey(const ValueKey('excel-import-department')));
        await tap(find.text('CSE').last);
        expect(find.text('Excel import destination'),findsOneWidget);
        await tap(find.byKey(const ValueKey('excel-import-batch')));
        expect(find.text('2022'),findsNothing);
        await tap(find.text('2024-2028').last);
        expect(find.text('Excel import destination'),findsOneWidget);
        await tap(find.byKey(const ValueKey('excel-import-class')));
        expect(find.text('Inactive class'),findsNothing);
        expect(picker.calls,0);
        await tap(find.text('CSE A').last);
        expect(find.text('Excel import destination'),findsOneWidget);
        await tap(find.text('Choose Excel file'));
      }
      expect(picker.calls,1);
      expect(find.text('Excel Import Preview'),findsOneWidget);
      expect(find.text('Class: CSE A'),findsOneWidget);
      expect(find.text('Ready to import: 1'),findsOneWidget);
      expect(find.text('Duplicates skipped: 1'),findsOneWidget);
      expect(find.text('Invalid records skipped: 1'),findsOneWidget);
      await tap(find.text('Import Students'));
      expect(imported?.single['departmentId'],'dept-cse');
      expect(imported?.single['classId'],'cls001');
      expect(imported?.single['rollNumber'],'000123');
      expect(imported?.single['phone'],'0123456789');
      expect(imported?.single['admissionBatch'],2024);
      if(!local)expect(find.text('Upload Student Data'),findsOneWidget);
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
  testWidgets('Quick Access import with no active classes cancels before file picker',(tester)async{
    final originalPicker=FilePickerPlatform.instance;
    final picker=_FixturePicker(_FixtureExcelFile(Uint8List(0)));
    FilePickerPlatform.instance=picker;addTearDown(()=>FilePickerPlatform.instance=originalPicker);
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':return {'departments':[{r'$id':'dept-cse','department_code':'CSE','department_name':'CSE','is_active':true}]};
        case 'admin.students.list':return {'students':[]};
        case 'admin.staff.list':return {'staff':[]};
        case 'admin.batches.list':return {'batches':[{'id':'b1','admissionBatch':2024,'label':'2024-2028','isActive':true}]};
        case 'admin.batchClasses.list':return {'classes':[]};
        default:throw StateError('Unexpected mutation or operation $action');
      }
    };
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'fixture',initialPassword:'not-live',onLogout:(){})));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Upload Student Data'));await tester.pumpAndSettle();
    for(final choice in [('excel-import-department','CSE'),('excel-import-batch','2024-2028')]){
      await tester.tap(find.byKey(ValueKey(choice.$1)));await tester.pumpAndSettle();
      await tester.tap(find.text(choice.$2).last);await tester.pumpAndSettle();
      expect(find.text('Excel import destination'),findsOneWidget);
    }
    expect(find.textContaining('No active classes'),findsOneWidget);
    expect(picker.calls,0);
    await tester.tap(find.text('Cancel'));await tester.pumpAndSettle();
    expect(find.text('Upload Student Data'),findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}

final class _FixtureExcelFile extends PlatformFile {
  final Uint8List bytes;
  _FixtureExcelFile(this.bytes);
  @override String get name=>'fixture.xlsx';
  @override Uri get uri=>Uri(scheme:'fixture',path:'fixture.xlsx');
  @override Never get xFile=>throw UnsupportedError('Mock only');
  @override int lengthSync()=>bytes.length;
  @override Future<int?> length() async=>bytes.length;
  @override Future<Uint8List> readAsBytes() async=>bytes;
  @override Stream<Uint8List> readAsByteStream() async*{yield bytes;}
}
class _FixturePicker extends FilePickerPlatform {
  final PlatformFile file;
  _FixturePicker(this.file);
  int calls=0;
  @override Future<List<PlatformFile>> pickFiles({
    String? dialogTitle,String? initialDirectory,FileType type=FileType.any,List<String>? allowedExtensions,
    Function(FilePickerStatus)? onFileLoading,int compressionQuality=0,
    AndroidOptions androidOptions=const AndroidOptions(),DarwinOptions darwinOptions=const DarwinOptions(),
    WindowsOptions windowsOptions=const WindowsOptions(),LinuxOptions linuxOptions=const LinuxOptions(),WebOptions webOptions=const WebOptions(),
  }) async{calls++;return [file];}
}
