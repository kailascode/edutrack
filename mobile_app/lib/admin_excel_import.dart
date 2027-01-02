
import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:file_picker/file_picker.dart';
import 'package:excel/excel.dart';

class ExcelImportedStudent {
  final String name;
  final String roll;
  final String email;
  final String phone;
  final String parentPhone;
  final String department;
  final String batch;

  const ExcelImportedStudent({
    required this.name,
    required this.roll,
    required this.email,
    required this.phone,
    required this.parentPhone,
    required this.department,
    required this.batch,
  });
}

class ExcelImportResult {
  final List<ExcelImportedStudent> students;
  final int total;
  final int duplicates;
  final int invalid;

  const ExcelImportResult({
    required this.students,
    required this.total,
    required this.duplicates,
    required this.invalid,
  });
}

String _cellText(dynamic cell) {
  final value = cell?.value;

  if (value == null) return '';

  if (value is TextCellValue) {
    return (value.value.text ?? '').trim();
  }

  if (value is IntCellValue) {
    return value.value.toString();
  }

  if (value is DoubleCellValue) {
    return value.value.toString();
  }

  if (value is DateCellValue || value is DateTimeCellValue) {
    return value.toString().trim();
  }

  return value.toString().trim();
}

String _normalizeHeader(String value) {
  return value.toLowerCase().replaceAll(
        RegExp(r'[^a-z0-9]'),
        '',
      );
}

String _normalizeBatch(String value) {
  final year = int.tryParse(value.trim());

  if (year != null && year >= 2000 && year <= 2099) {
    return '$year-${year + 4}';
  }

  return value.trim();
}

class ExcelImportPreview {
  final ExcelImportResult result;
  final List<String> preview;
  const ExcelImportPreview(this.result,this.preview);
}

// Pure workbook parsing runs in a separate isolate on Android. No UI, disk,
// or network state is retained, and the preview can be tested independently.
ExcelImportPreview parseExcelStudentImport(Map<String,Object?> args) {
  // Decode the Excel workbook.
  final workbook = Excel.decodeBytes(args['bytes'] as List<int>);
  final departments=args['departments'] as List<String>;
  final departmentAliases=args['departmentAliases'] as Map<String,String>;
  final existingRolls=args['existingRolls'] as Set<String>;
  final expectedDepartment=args['expectedDepartment'] as String?;
  final expectedAdmissionYear=args['expectedAdmissionYear'] as int?;

  if (workbook.tables.isEmpty) {
    throw const FormatException('The Excel file contains no worksheets.');
  }

  List<List<Data?>>? rows;

  for (final candidate in workbook.tables.values) {
    final candidateRows=candidate.rows;
    if (candidateRows.isNotEmpty) {
      rows = candidateRows;
      break;
    }
  }

  if (rows == null || rows.length < 2) {
    throw const FormatException('The Excel file has no student records.');
  }

  // Read and normalize the Excel headers.
  final headers = rows.first
      .map((cell) => _normalizeHeader(_cellText(cell)))
      .toList();

  int findColumn(List<String> aliases) {
    return headers.indexWhere(aliases.contains);
  }

  final nameCol = findColumn([
    'name',
    'studentname',
    'fullname',
  ]);

  final rollCol = findColumn([
    'roll',
    'rollnumber',
    'rollno',
    'studentid',
    'universityid',
    'admissionnumber',
  ]);

  final emailCol = findColumn([
    'email',
    'emailid',
    'emailaddress',
    'studentemail',
  ]);

  final phoneCol = findColumn([
    'phone',
    'phonenumber',
    'contactnumber',
    'mobile',
    'mobilenumber',
  ]);

  final parentCol = findColumn([
    'parentphone',
    'parentmobile',
    'guardianphone',
    'parentcontact',
  ]);

  final departmentCol = findColumn([
    'department',
    'dept',
    'departmentcode',
    'departmentname',
    'deptcode',
  ]);

  final batchCol = findColumn([
    'batch',
    'admissionbatch',
    'admissionyear',
    'joiningyear',
    'academicbatch',
    'year',
  ]);

  // Check required columns.
  if ([
    nameCol,
    rollCol,
    emailCol,
    phoneCol,
    departmentCol,
    batchCol,
  ].contains(-1)) {
    throw const FormatException('Required columns are missing. Check the Excel headers.');
  }

  String getValue(List<dynamic> row, int column) {
    if (column < 0 || column >= row.length) {
      return '';
    }

    return _cellText(row[column]);
  }

  final imported = <ExcelImportedStudent>[];

  // Existing student IDs are treated as duplicates.
  final seenRolls = existingRolls
      .map((roll) => roll.trim().toLowerCase())
      .toSet();

  int duplicates = 0;
  int invalid = 0;
  int total = 0;

  final preview = <String>[];

  // Validate every student row.
  for (int i = 1; i < rows.length; i++) {
    final row = rows[i];

    // Ignore completely empty rows.
    if (row.every((cell) => _cellText(cell).isEmpty)) {
      continue;
    }

    total++;

    final name = getValue(row, nameCol);
    final roll = getValue(row, rollCol);
    final email = getValue(row, emailCol);
    final phone = getValue(row, phoneCol);
    final parentPhone = getValue(row, parentCol);
    final departmentInput = getValue(row, departmentCol);
    final batch = _normalizeBatch(
      getValue(row, batchCol),
    );

    // Match department against Admin's department list.
    final matching = departments.where(
      (department) =>
          department.toLowerCase() ==
          departmentInput.toLowerCase(),
    );

    final department =
        matching.isEmpty ? departmentAliases[departmentInput.trim().toLowerCase()] : matching.first;

    String status;

    // Validate required fields.
    if (name.isEmpty ||
        roll.isEmpty ||
        email.isEmpty ||
        phone.isEmpty ||
        batch.isEmpty ||
        department == null ||
        !email.contains('@')) {
      invalid++;
      status = 'Invalid';
    } else if (seenRolls.contains(roll.trim().toLowerCase())) {
      duplicates++;
      status = 'Duplicate';
    } else {
      // Register the ID to prevent duplicates within this file.
      seenRolls.add(roll.trim().toLowerCase());

      imported.add(
        ExcelImportedStudent(
          name: name,
          roll: roll,
          email: email,
          phone: phone,
          parentPhone: parentPhone,
          department: department,
          batch: batch,
        ),
      );

      status = 'Ready';
    }

    // Keep the preview limited to 15 records.
    if (preview.length < 15) {
      preview.add('$roll  ·  $name  ·  $status');
    }
  }

  if (expectedDepartment != null && expectedAdmissionYear != null &&
      imported.any((s) => s.department != expectedDepartment ||
        int.tryParse(s.batch.split('-').first.trim()) != expectedAdmissionYear)) {
    throw const FormatException('Excel students must match the selected class department and admission year. No records imported.');
  }

  return ExcelImportPreview(ExcelImportResult(students:imported,total:total,duplicates:duplicates,invalid:invalid),preview);
}

Future<ExcelImportResult?> importStudentsFromExcel({
  required BuildContext context,
  required List<String> departments,
  required Set<String> existingRolls,
  Map<String, String> departmentAliases = const {},
  String? expectedDepartment,
  int? expectedAdmissionYear,
  String? targetClassLabel,
  ValueChanged<String?>? onProgress,
}) async {
  try {
    // Select an Excel file.
    // file_picker 13.6.3 returns List<PlatformFile> directly.
    onProgress?.call(null);
    final result = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['xlsx'],
    );

    if (result.isEmpty || !context.mounted) {
      return null;
    }

    final picked = result.first;

    // PlatformFile supports both Android and browser byte access.
    onProgress?.call('Opening selected Excel file…');
    final bytes = await picked.readAsBytes();

    if (bytes.isEmpty) {
      if (context.mounted) {
        _showMessage(
          context,
          'Could not read the selected Excel file.',
        );
      }
      return null;
    }

    if (!context.mounted) return null;

    onProgress?.call('Reading and validating Excel file…');
    final parsed=await compute(parseExcelStudentImport,<String,Object?>{
      'bytes':bytes,
      'departments':List<String>.of(departments),
      'departmentAliases':Map<String,String>.of(departmentAliases),
      'existingRolls':Set<String>.of(existingRolls),
      'expectedDepartment':expectedDepartment,
      'expectedAdmissionYear':expectedAdmissionYear,
    });
    if(!context.mounted)return null;
    final resultData=parsed.result;
    final imported=resultData.students, total=resultData.total,
      duplicates=resultData.duplicates, invalid=resultData.invalid, preview=parsed.preview;
    onProgress?.call(null);

    // Show the import confirmation preview.
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Excel Import Preview'),
        content: SizedBox(
          width: 420,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if(targetClassLabel!=null)Text('Class: '+targetClassLabel),
                Text('Total records: $total'),
                Text('Ready to import: ${imported.length}'),
                Text('Duplicates skipped: $duplicates'),
                Text('Invalid records skipped: $invalid'),

                const Divider(height: 24),

                const Text(
                  'Student preview',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                  ),
                ),

                const SizedBox(height: 8),

                ...preview.map(
                  (item) => Padding(
                    padding: const EdgeInsets.only(
                      bottom: 7,
                    ),
                    child: Text(
                      item,
                      style: const TextStyle(
                        fontSize: 12,
                      ),
                    ),
                  ),
                ),

                if (total > preview.length)
                  Text(
                    '+ ${total - preview.length} more records',
                  ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () {
              Navigator.pop(dialogContext, false);
            },
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: imported.isEmpty
                ? null
                : () {
                    Navigator.pop(dialogContext, true);
                  },
            child: const Text('Import Students'),
          ),
        ],
      ),
    );

    if (confirmed != true) {
      return null;
    }

    return ExcelImportResult(
      students: imported,
      total: total,
      duplicates: duplicates,
      invalid: invalid,
    );
  } catch (e) {
    if (context.mounted) {
      _showMessage(
        context,
        e is FormatException ? e.message : 'Excel reading failed: $e',
      );
    }

    return null;
  } finally {
    onProgress?.call(null);
  }
}

void _showMessage(
  BuildContext context,
  String message,
) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(message),
    ),
  );
}
