
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/main.dart';

void main() {
  testWidgets('EduTrack login screen loads', (WidgetTester tester) async {
    await tester.pumpWidget(const EduTrackApp());

    expect(find.text('EduTrack'), findsOneWidget);
    expect(find.text('Smart Academic Management System'), findsOneWidget);
    expect(find.text('Login'), findsOneWidget);
    expect(find.text('Create Account'), findsOneWidget);
  });
}
