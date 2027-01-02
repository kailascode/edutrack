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
}
