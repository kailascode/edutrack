import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/main.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/staff_workspace.dart';

class FixtureAuth extends LoginAuth {
  FixtureAuth(this.role);
  final String role;
  static const id = 'fixture1001';
  static const permanent = 'MockNewPass9!';
  bool changed = false, signedIn = false, failSave = false;
  int changes = 0, freshLogins = 0;
  @override
  Future<Map<String,dynamic>> currentProfile() async {
    if (!signedIn) throw Exception('No session');
    return {'loginId': id, 'role': role.toLowerCase(), 'mustChangePassword': !changed};
  }
  @override
  Future<Map<String,dynamic>> signIn(String loginId, String password) async {
    if (loginId != id || password != (changed ? permanent : id)) {
      throw Exception('Invalid login');
    }
    if (changed) freshLogins++;
    signedIn = true;
    return currentProfile();
  }
  @override
  Future<void> changePassword(String password) async {
    if (failSave) throw Exception('Fixture save failed.');
    if (!signedIn || changed || password != permanent) throw Exception('Incorrect fixture request');
    changed = true;
    changes++;
  }
  @override
  Future<void> signOut() async { signedIn = false; }
}

void main() {
  setUp(() {
    EduTrackApi.debugRequestOverride = (action, payload) async {
      switch(action) {
        case 'student.dashboard': return {'summary': {}};
        case 'student.attendance.get': return {'records': [], 'subjectStats': []};
        case 'student.assignments.list': return {'pending': [], 'submitted': [], 'graded': []};
        case 'student.notices.list': return {'notices': []};
        case 'student.materials.list': return {'materials': [], 'subjects': []};
        case 'staff.classes.list': return {'classes': []};
        case 'staff.assignments.list': return {'assignments': []};
        case 'staff.notices.list': return {'notices': []};
        case 'staff.materials.list': return {'materials': []};
        case 'notifications.list': return {'notifications': []};
        default: throw StateError('Unexpected fixture route: $action');
      }
    };
  });
  tearDown(() { EduTrackApi.debugRequestOverride = null; });

  Future<void> startLogin(WidgetTester tester, FixtureAuth auth, String password) async {
    await tester.pumpWidget(MaterialApp(key: UniqueKey(), home: LoginScreen(auth: auth)));
    await tester.pumpAndSettle();
    if(auth.role == 'Staff') {
      await tester.tap(find.byType(DropdownButtonFormField<String>));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Staff').last);
      await tester.pumpAndSettle();
    }
    await tester.enterText(find.byType(TextField).at(0), FixtureAuth.id);
    await tester.enterText(find.byType(TextField).at(1), password);
    await tester.tap(find.widgetWithText(FilledButton, 'Sign In'));
    await tester.pumpAndSettle();
  }

  for (final role in ['Student','Staff']) {
    testWidgets('$role first login opens separate page and new password survives returning sign-in', (tester) async {
      tester.view.physicalSize = const Size(430, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final auth = FixtureAuth(role);
      await startLogin(tester,auth,FixtureAuth.id);
      expect(find.byType(FirstLoginPasswordPage), findsOneWidget);
      final newField = find.byKey(const Key('first-new-password'));
      final confirmField = find.byKey(const Key('first-confirm-password'));
      final submit = find.widgetWithText(FilledButton,'Create Password');
      await tester.enterText(newField,FixtureAuth.permanent);
      await tester.enterText(confirmField,'Mismatch');
      await tester.ensureVisible(submit); await tester.tap(submit); await tester.pumpAndSettle();
      expect(find.text('Passwords do not match.'), findsOneWidget);
      expect(auth.changes,0);
      await tester.enterText(confirmField,FixtureAuth.permanent);
      auth.failSave = true;
      await tester.ensureVisible(submit); await tester.tap(submit); await tester.pumpAndSettle();
      expect(find.text('Fixture save failed.'), findsOneWidget);
      expect(find.byType(FirstLoginPasswordPage), findsOneWidget);
      expect(auth.changes,0);
      auth.failSave = false;
      await tester.ensureVisible(submit); await tester.tap(submit); await tester.pumpAndSettle();
      expect(auth.changes,1);
      expect(auth.freshLogins,1);
      expect(find.byType(FirstLoginPasswordPage), findsNothing);
      if(role == 'Staff') {
        expect(find.byType(StaffWorkspaceScreen),findsOneWidget);
      } else {
        expect(find.byType(DashboardScreen),findsOneWidget);
      }
      await tester.pumpWidget(const SizedBox.shrink()); await tester.pumpAndSettle();
      await startLogin(tester,auth,FixtureAuth.permanent);
      expect(auth.freshLogins,2);
      expect(find.byType(FirstLoginPasswordPage),findsNothing);
      if(role == 'Staff') {
        expect(find.byType(StaffWorkspaceScreen),findsOneWidget);
      } else {
        expect(find.byType(DashboardScreen),findsOneWidget);
      }
      expect(tester.takeException(),isNull);
    });
  }
}
