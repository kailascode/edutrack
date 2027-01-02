import 'dart:async';
import 'dart:convert';

// Match the existing app's MaterialLocalizations until the full app migrates.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/main.dart';
import 'package:mobile_app/material_viewers.dart';
import 'package:mobile_app/staff_workspace.dart';

final _viewers = [
  {
    'studentId': 's1',
    'fullName': 'Student One',
    'rollNumber': 'ROLL1',
    'firstOpenedAt': '2027-01-01T10:00:00Z',
    'lastOpenedAt': '2027-01-02T10:00:00Z',
  },
];
final _notViewed = [
  {'studentId': 's2', 'fullName': 'Student Two', 'rollNumber': 'ROLL2'},
];

void main() {
  tearDown(() => EduTrackApi.debugRequestOverride = null);

  test('report refuses incomplete or overlapping viewer rosters', () {
    final report = MaterialViewerReport.fromResponse({
      'viewers': _viewers,
      'notViewed': _notViewed,
    });
    expect(report.opened.single.fullName, 'Student One');
    expect(report.notOpened.single.fullName, 'Student Two');
    expect(report.opened.single.firstOpenedAt, DateTime.utc(2027, 1, 1, 10));
    expect(
      () => MaterialViewerReport.fromResponse({'viewers': []}),
      throwsFormatException,
    );
    expect(
      () => MaterialViewerReport.fromResponse({
        'viewers': _viewers,
        'notViewed': [_viewers.first],
      }),
      throwsFormatException,
    );
    expect(
      () => MaterialViewerReport.fromResponse({
        'viewers': [
          {..._viewers.first, 'lastOpenedAt': '2026-01-01T10:00:00Z'},
        ],
        'notViewed': [],
      }),
      throwsFormatException,
    );
  });

  testWidgets(
    'staff eye icon opens only the selected material roster at phone width',
    (tester) async {
      tester.view.physicalSize = const Size(430, 1000);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final report = Completer<Map<String, dynamic>>();
      final calls = <Map<String, dynamic>>[];
      EduTrackApi.debugRequestOverride = (action, payload) async {
        switch (action) {
          case 'staff.classes.list':
            return {
              'classes': [
                {
                  'id': 'cls',
                  'className': 'CSE A',
                  'departmentName': 'CSE',
                  'academicYear': '2024-2028',
                  'students': [],
                  'subjects': [],
                },
              ],
            };
          case 'staff.assignments.list':
            return {'assignments': []};
          case 'staff.notices.list':
            return {'notices': []};
          case 'notifications.list':
            return {'notifications': []};
          case 'staff.materials.list':
            return {
              'materials': [
                {
                  r'$id': 'm1',
                  'title': 'Lecture notes with a long filename',
                  'class_id': 'cls',
                  'attachments': [],
                },
                {
                  r'$id': 'm2',
                  'title': 'Exam notes',
                  'class_id': 'cls',
                  'attachments': [],
                },
              ],
            };
          case 'staff.materials.viewers':
            calls.add(payload);
            if (calls.length == 1) return report.future;
            return {'viewers': [], 'notViewed': []};
          default:
            throw StateError('Unexpected fixture action $action');
        }
      };
      Future<void> tap(Finder finder) async {
        await tester.ensureVisible(finder);
        await tester.tap(finder);
        await tester.pumpAndSettle();
      }

      await tester.pumpWidget(
        MaterialApp(
          home: StaffWorkspaceScreen(
            staffId: 'fixture',
            initialPassword: 'fixture',
            onPasswordChanged: (_) {},
            onLogout: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tap(
        find.descendant(
          of: find.byType(NavigationBar),
          matching: find.text('Study Materials'),
        ),
      );
      tester.view.physicalSize = const Size(320, 1000);
      await tester.pumpAndSettle();
      final firstCard = find
          .ancestor(
            of: find.text('Lecture notes with a long filename'),
            matching: find.byType(Card),
          )
          .first;
      final eye = find.descendant(
        of: firstCard,
        matching: find.byTooltip('Material Viewers'),
      );
      expect(eye, findsOneWidget);
      expect(
        find.descendant(
          of: firstCard,
          matching: find.byTooltip('Edit Material Name'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: firstCard,
          matching: find.byTooltip('Delete Material'),
        ),
        findsOneWidget,
      );
      await tester.ensureVisible(eye);
      await tester.tap(eye);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('Loading viewer roster…'), findsOneWidget);
      expect(calls, [
        {'materialId': 'm1'},
      ]);
      report.complete({'viewers': _viewers, 'notViewed': _notViewed});
      await tester.pumpAndSettle();
      expect(find.text('Opened (1)'), findsOneWidget);
      expect(find.text('No recorded opening (1)'), findsOneWidget);
      expect(find.text('Student One'), findsOneWidget);
      expect(find.text('Roll no: ROLL1'), findsOneWidget);
      expect(find.text('Student Two'), findsOneWidget);
      expect(find.text('Roll no: ROLL2'), findsOneWidget);
      expect(find.textContaining('First opened:'), findsOneWidget);
      expect(find.textContaining('Last opened:'), findsOneWidget);
      expect(
        find.textContaining('does not mean the student read or understood'),
        findsOneWidget,
      );
      await tap(find.text('Close'));
      final secondCard = find
          .ancestor(of: find.text('Exam notes'), matching: find.byType(Card))
          .first;
      await tap(
        find.descendant(
          of: secondCard,
          matching: find.byTooltip('Material Viewers'),
        ),
      );
      expect(find.text('Opened (0)'), findsOneWidget);
      expect(find.text('No recorded opening (0)'), findsOneWidget);
      expect(find.text('Student One'), findsNothing);
      expect(calls, [
        {'materialId': 'm1'},
        {'materialId': 'm2'},
      ]);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets('failed roster stays distinct from zero viewers and can retry', (
    tester,
  ) async {
    var attempts = 0;
    EduTrackApi.debugRequestOverride = (action, payload) async {
      expect(action, 'staff.materials.viewers');
      expect(payload, {'materialId': 'm1'});
      attempts++;
      if (attempts == 1)
        throw const EduTrackRequestException('FORBIDDEN', 'Unavailable');
      return {'viewers': _viewers, 'notViewed': _notViewed};
    };
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: MaterialViewersDialog(materialId: 'm1', materialTitle: 'Notes'),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Could not load the viewer roster.'), findsOneWidget);
    expect(find.text('Opened (0)'), findsNothing);
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Opened (1)'), findsOneWidget);
    expect(attempts, 2);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets(
    'student materials disclose activity visibility before opening files',
    (tester) async {
      tester.view.physicalSize = const Size(320, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final materialDataCalls = <Map<String, dynamic>>[];
      EduTrackApi.debugRequestOverride = (action, payload) async {
        switch (action) {
          case 'student.dashboard':
            return {'summary': {}};
          case 'student.attendance.get':
            return {'records': [], 'subjectStats': []};
          case 'student.assignments.list':
            return {'pending': [], 'submitted': [], 'graded': []};
          case 'student.notices.list':
            return {'notices': []};
          case 'student.materials.list':
            return {
              'materials': [
                {
                  r'$id': 'm1',
                  'title': 'Fixture notes',
                  'subject_id': 's1',
                  'subjectName': 'Physics',
                  'attachments': [
                    {r'$id': 'a1', 'file_name': 'fixture.txt'},
                  ],
                },
              ],
              'subjects': [
                {r'$id': 's1', 'subject_name': 'Physics'},
              ],
            };
          case 'files.capabilities':
            expect(payload.containsKey('recordMaterialOpen'), isFalse);
            return {};
          case 'files.download':
            materialDataCalls.add(payload);
            expect(payload, {'attachmentId': 'a1', 'recordMaterialOpen': true});
            return {
              'fileName': 'fixture.txt',
              'mimeType': 'text/plain',
              'base64': base64Encode(utf8.encode('Authorized fixture file.')),
            };
          case 'notifications.list':
            return {'notifications': []};
          case 'student.content.hidden.list':
            return {'hidden': []};
          default:
            throw StateError('Unexpected action $action');
        }
      };
      await tester.pumpWidget(
        const MaterialApp(home: DashboardScreen(role: 'Student')),
      );
      await tester.pumpAndSettle();
      await tester.tap(
        find.descendant(
          of: find.byType(NavigationBar),
          matching: find.text('Materials'),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.textContaining(
          'Opening or downloading study materials may be recorded',
        ),
        findsOneWidget,
      );
      expect(materialDataCalls, isEmpty);
      await tester.ensureVisible(find.text('Physics'));
      await tester.tap(find.text('Physics'));
      await tester.pumpAndSettle();
      expect(materialDataCalls, isEmpty);
      await tester.tap(find.text('View'));
      await tester.pumpAndSettle();
      expect(find.text('Authorized fixture file.'), findsOneWidget);
      expect(materialDataCalls.length, 1);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Download'));
      await tester.pumpAndSettle();
      // Native save is not available in a widget test, but the actual download
      // button made an authorized data request through the same private flow.
      expect(materialDataCalls.length, 2);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}
