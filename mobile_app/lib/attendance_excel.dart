import 'dart:typed_data';
import 'package:excel/excel.dart';

Uint8List buildAttendanceExcel(Map<String,dynamic> report){
  final excel=Excel.createExcel();
  final sheet=excel['Attendance'];
  excel.delete('Sheet1');
  final subjects=(report['subjects'] as List).cast<Map>();
  final rows=(report['rows'] as List).cast<Map>();
  sheet.appendRow([TextCellValue('Student Name'),TextCellValue('Roll Number'),
    for(final subject in subjects)TextCellValue(subject['subjectName'].toString()+' ('+subject['subjectCode'].toString()+') %'),
    TextCellValue('Overall Attendance %')]);
  for(final row in rows){
    final stats={for(final entry in (row['subjectStats'] as List).cast<Map>()) entry['subjectId']:entry['percentage']};
    CellValue? percent(dynamic value)=>value is num?DoubleCellValue(value.toDouble()):null;
    sheet.appendRow([TextCellValue(row['studentName'].toString()),TextCellValue(row['rollNumber'].toString()),
      for(final subject in subjects)percent(stats[subject['subjectId']]),percent((row['overall'] as Map)['percentage'])]);
  }
  return Uint8List.fromList(excel.encode()!);
}
