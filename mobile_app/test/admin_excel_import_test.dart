import 'dart:async';
import 'package:flutter/material.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:excel/excel.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_excel_import.dart';

Map<String,Object?> fixture(List<List<String>> students,{String? dept='CSE',int? year=2024}) {
  final excel=Excel.createExcel();
  final sheet=excel['Sheet1'];
  for(final row in [['Student Name','Roll Number','Email','Phone','Department','Batch'],...students]) {
    sheet.appendRow(row.map((v)=>TextCellValue(v)).toList());
  }
  return {'bytes':excel.encode()!, 'departments':<String>['CSE','ECE'],
    'departmentAliases':<String,String>{'computer science':'CSE'},'existingRolls':<String>{'existing'},
    'expectedDepartment':dept,'expectedAdmissionYear':year};
}

void main(){
  test('Background Excel parser preserves preview, aliases, duplicate and invalid handling',()async{
    final result=await compute(parseExcelStudentImport,fixture([
      ['Synthetic A','a','a@example.invalid','123','Computer Science','2024'],
      ['Synthetic B','A','b@example.invalid','123','CSE','2024'],
      ['Old','existing','old@example.invalid','123','CSE','2024'],
      ['Invalid','invalid','not-mail','123','CSE','2024'],
      ['','','','','',''],
    ]));
    expect(result.result.total,4);expect(result.result.duplicates,2);expect(result.result.invalid,1);
    expect(result.result.students.single.department,'CSE');expect(result.result.students.single.batch,'2024-2028');
    expect(result.preview,hasLength(4));
  });
  test('Reject an Excel file for a different class destination',(){
    expect(()=>parseExcelStudentImport(fixture([['Synthetic','a','a@example.invalid','123','ECE','2024']])),throwsFormatException);
    expect(()=>parseExcelStudentImport(fixture([['Synthetic','a','a@example.invalid','123','CSE','2025']])),throwsFormatException);
  });
  test('Large preview is bounded to fifteen records',(){
    final result=parseExcelStudentImport(fixture(List.generate(100,(i)=>['Student $i','id$i','s$i@example.invalid','123','CSE','2024'])));
    expect(result.result.students,hasLength(100));expect(result.preview,hasLength(15));
  });
  testWidgets('Quick Access destination remains open, discards stale loads and retries inline',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(()=>EduTrackApi.debugRequestOverride=null);
    final firstDepartment=Completer<Map<String,dynamic>>();
    var classCalls=0;
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':return {'departments':[
          {r'$id':'d1','department_code':'CSE','department_name':'CSE','is_active':true},
          {r'$id':'d2','department_code':'ECE','department_name':'ECE','is_active':true}]};
        case 'admin.students.list':return {'students':[]};
        case 'admin.staff.list':return {'staff':[]};
        case 'admin.batches.list':
          if(payload['departmentId']=='d1')return firstDepartment.future;
          expect(payload['departmentId'],'d2');return {'batches':[{'id':'b2','admissionBatch':2024,'label':'2024-2028','isActive':true}]};
        case 'admin.batchClasses.list':
          expect(payload,{'batchId':'b2'});classCalls++;
          if(classCalls==1)throw const EduTrackRequestException('FAIL','Temporary connection failure');
          return {'classes':[{'id':'c2','className':'ECE A','isActive':true}]};
        default:throw StateError('Unexpected operation $action');
      }
    };
    Future<void> tap(Finder f)async{await tester.tap(f);await tester.pump();await tester.pump(const Duration(milliseconds:400));}
    Future<void> choose(String key,String label)async{await tap(find.byKey(ValueKey(key)));await tap(find.text(label).last);}
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock-only',onLogout:(){})));await tester.pumpAndSettle();
    await tap(find.text('Upload Student Data'));
    await choose('excel-import-department','CSE');
    expect(find.textContaining('Loading available batches'),findsOneWidget);
    expect(find.text('Excel import destination'),findsOneWidget);
    await choose('excel-import-department','ECE');
    firstDepartment.complete({'batches':[{'id':'b1','admissionBatch':2021,'label':'2021-2025','isActive':true}]});await tester.pump();
    await tap(find.byKey(const ValueKey('excel-import-batch')));
    expect(find.text('2021-2025'),findsNothing);
    await tap(find.text('2024-2028').last);
    expect(find.textContaining('Temporary connection failure'),findsOneWidget);
    expect(find.text('Excel import destination'),findsOneWidget);
    await tap(find.text('Retry'));
    await choose('excel-import-class','ECE A');
    final continueButton=find.widgetWithText(FilledButton,'Choose Excel file');
    expect(tester.widget<FilledButton>(continueButton).onPressed,isNotNull);
    expect(classCalls,2);
    await tap(find.text('Cancel'));
    expect(find.text('Upload Student Data'),findsOneWidget);
    expect(find.text('Excel import destination'),findsNothing);
    expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });

}
