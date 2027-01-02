import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/main.dart';

String dateKey(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

void main() {
  tearDown(() => EduTrackApi.debugRequestOverride = null);
  testWidgets('attendance circles, correct denominators and daily absent results',
      (tester) async {
    tester.view.physicalSize = const Size(390, 1000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final today = DateTime.now();
    final yesterday = today.subtract(const Duration(days: 1));
    var attendanceLoads = 0;
    EduTrackApi.debugRequestOverride = (action, payload) async {
      switch (action) {
        case 'student.attendance.get':
          attendanceLoads++;
          return {
            'overall': {'present': 18, 'total': 20, 'percentage': 90},
            'subjectStats': [
              {'subjectName': 'Physics', 'present': 18, 'total': 20, 'percentage': 90},
              {'subjectName': 'Mathematics', 'present': 0, 'total': 0, 'percentage': 0},
            ],
            'records': [
              {'subjectName': 'Physics', 'attendance_date': '${dateKey(today)}T00:00:00.000Z', 'attendance_status': 'absent'},
              {'subjectName': 'Physics', 'attendance_date': '${dateKey(yesterday)}T00:00:00.000Z', 'attendance_status': 'present'},
            ],
          };
        case 'student.dashboard': return {'summary': {}};
        case 'student.assignments.list': throw StateError('Synthetic unrelated outage');
        case 'student.notices.list': return {'notices': []};
        case 'student.materials.list': return {'materials': [], 'subjects': []};
        case 'notifications.list': return {'notifications': []};
        case 'student.content.hidden.list': return {'hidden': []};
        default: return <String, dynamic>{};
      }
    };
    await tester.pumpWidget(const MaterialApp(home: DashboardScreen(role: 'Student')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Attendance').first);
    await tester.pumpAndSettle();
    expect(find.text('Overall Attendance'), findsOneWidget);
    expect(find.text('90%'), findsNWidgets(2));
    expect(find.text('18/20 classes attended'), findsNWidgets(2));
    expect(find.text('0/0 classes attended'), findsOneWidget);
    expect(find.text('No classes marked yet'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsNWidgets(3));
    await tester.ensureVisible(find.text('Absent'));
    expect(find.text('Absent'), findsOneWidget);
    await tester.ensureVisible(find.byKey(const Key('attendance-date-picker')));
    await tester.tap(find.byKey(const Key('attendance-date-picker')));
    await tester.pumpAndSettle();
    // Use text entry to select a date even if yesterday falls in the prior month.
    await tester.tap(find.byIcon(Icons.edit_outlined));
    await tester.pumpAndSettle();
    final input = find.byType(TextField);
    await tester.enterText(input, '${yesterday.month}/${yesterday.day}/${yesterday.year}');
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const Key('attendance-date-search')));
    await tester.tap(find.byKey(const Key('attendance-date-search')));
    await tester.pumpAndSettle();
    expect(find.text('Present'), findsOneWidget);
    expect(find.text('Absent'), findsNothing);
    expect(attendanceLoads, greaterThanOrEqualTo(2));
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
