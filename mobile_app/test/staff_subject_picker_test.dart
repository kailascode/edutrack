import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/staff_workspace.dart';

void main() {
  tearDown(() => EduTrackApi.debugRequestOverride = null);

  void attendanceTest(String title, {required bool startsWithClass}) {
    testWidgets(title, (tester) async {
      tester.view.physicalSize = const Size(430, 1000);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      bool added = startsWithClass;
      var created = false;
      var subjectCatalogCalls = 0;
      String? loadedSubject;
      EduTrackApi.debugRequestOverride = (action, payload) async {
        final classRow = {
          'id': 'fixture-class',
          'className': 'Fixture Batch',
          'classCode': 'FB',
          'departmentName': 'Civil',
          'departmentCode': 'CE',
          'academicYear': '2024-2028',
          'batchId':'fixture-batch',
          'students': [],
          'subjects': created ? [{'id': 'fixture-subject', 'name': 'Physics'}] : [],
        };
        switch (action) {
          case 'staff.classes.list':
            return {'classes': added ? [classRow] : []};
          case 'staff.assignments.list':
            return {'assignments': []};
          case 'staff.notices.list':
            return {'notices': []};
          case 'staff.materials.list':
            return {'materials': []};
          case 'notifications.list':
            return {'notifications': []};
          case 'staff.classes.catalog':
            expect(startsWithClass, isFalse);
            return {'classes': [{...classRow, 'selected': added}]};
          case 'staff.classes.select':
            expect(payload, {'classId': 'fixture-class'});
            added = true;
            return {};
          case 'staff.subjects.catalog':
            expect(added, isTrue);
            expect(payload, {'classId': 'fixture-class'});
            subjectCatalogCalls++;
            return {'subjects': [
              for (var i=0; i<40; i++) {'id':'existing-$i','name':'Existing Subject $i','code':'EX$i','selected':false},
            ]};
          case 'staff.subjects.create':
            expect(added, isTrue);
            expect(payload, {
              'classId': 'fixture-class',
              'subjectName': 'Physics',
              'subjectCode': 'PHY',
            });
            created = true;
            return {'subject': {'id': 'fixture-subject'}};
          case 'staff.attendance.get':
            expect(payload['classId'], 'fixture-class');
            loadedSubject = payload['subjectId'] as String;
            return {'records': []};
          default:
            throw StateError('Unexpected mock $action');
        }
      };

      await tester.pumpWidget(MaterialApp(home: StaffWorkspaceScreen(
        staffId: 'fixture', initialPassword: 'fixture',
        onPasswordChanged: (_) {}, onLogout: () {},
      )));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Attendance'));
      await tester.pumpAndSettle();
      expect(subjectCatalogCalls, 0);
      final choose = find.widgetWithText(OutlinedButton, 'Choose / Add Subject');
      expect(tester.widget<OutlinedButton>(choose).onPressed, isNotNull);
      await tester.tap(choose);
      await tester.pumpAndSettle();
      expect(subjectCatalogCalls, 0);
      expect(find.text(startsWithClass ? 'Choose a class' : 'Add Class'), findsWidgets);
      if(!startsWithClass) {
        expect(find.text('Fixture Batch'),findsNothing);
        await tester.tap(find.byKey(const Key('staff-catalog-department')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Civil (CE)').last);
        await tester.pumpAndSettle();
        expect(find.text('Fixture Batch'),findsNothing);
        await tester.tap(find.byKey(const Key('staff-catalog-batch')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('2024-2028').last);
        await tester.pumpAndSettle();
      }
      await tester.tap(find.descendant(
        of: find.byType(AlertDialog), matching: find.text('Fixture Batch')
      ));
      await tester.pumpAndSettle();
      expect(added, isTrue);
      expect(subjectCatalogCalls, 1);
      expect(find.text('Choose subject'), findsOneWidget);
      final topAdd = find.widgetWithText(FilledButton,'Add Subject');
      expect(topAdd.hitTestable(),findsOneWidget);
      final search = find.descendant(of: find.byType(AlertDialog), matching:find.byType(TextField));
      await tester.enterText(search,'Physics');
      await tester.pumpAndSettle();
      expect(find.text('No matching subject found.'),findsOneWidget);
      final missingAdd=find.widgetWithText(TextButton,'Add “Physics”');
      expect(missingAdd.hitTestable(),findsOneWidget);
      await tester.tap(startsWithClass ? missingAdd : topAdd);
      await tester.pumpAndSettle();
      final fields = find.descendant(of: find.byType(AlertDialog), matching: find.byType(TextField));
      expect(tester.widget<TextField>(fields.at(0)).controller?.text,'Physics');
      await tester.enterText(fields.at(1), 'PHY');
      await tester.tap(find.text('Create Subject'));
      await tester.pumpAndSettle();
      expect(created, isTrue);
      expect(loadedSubject, 'fixture-subject');
      expect(tester.takeException(), isNull);
    });
  }

  attendanceTest('Subject action offers class selection before querying subjects', startsWithClass: true);
  attendanceTest('Subject action can add an admin-created class when staff has none', startsWithClass: false);
}
