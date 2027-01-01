import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/student_ai_chat.dart';

void main() {
  tearDown(() => EduTrackApi.debugRequestOverride = null);

  Future<void> mountChat(WidgetTester tester) async {
    tester.view.physicalSize = const Size(430, 1000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(const MaterialApp(home: StudentAIChatScreen()));
    await tester.pumpAndSettle();
  }

  Future<void> consent(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('student-ai-adult')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('student-ai-consent')));
    await tester.pumpAndSettle();
  }

  Future<void> send(WidgetTester tester, String question) async {
    final input = find.byKey(const Key('student-ai-question'));
    await tester.ensureVisible(input);
    await tester.enterText(input, question);
    await tester.pumpAndSettle();
    final button = find.widgetWithText(FilledButton, 'Send');
    await tester.ensureVisible(button);
    await tester.tap(button);
    await tester.pumpAndSettle();
  }

  testWidgets('Student AI consent required, academic request and conversation history', (tester) async {
    final payloads = <Map<String, dynamic>>[];
    EduTrackApi.debugRequestOverride = (action, payload) async {
      expect(action, 'student.ai.chat');
      payloads.add(payload);
      return {'reply': 'A useful study answer.', 'truncated': false};
    };
    await mountChat(tester);
    expect(find.byKey(const Key('student-ai-question')), findsNothing);
    expect(payloads, isEmpty);
    await consent(tester);
    await send(tester, 'What is an array?');
    expect(payloads.length, 1);
    expect(payloads[0], {
      'message': 'What is an array?',
      'history': [],
      'adultConfirmed': true,
      'studyOnlyConsent': true,
    });
    expect(find.text('A useful study answer.'), findsOneWidget);
    await send(tester, 'What is indexing?');
    expect(payloads.length, 2);
    expect(payloads[1]['history'], [
      {'role': 'user', 'text': 'What is an array?'},
      {'role': 'model', 'text': 'A useful study answer.'},
    ]);
    final clear = find.byTooltip('Clear chat');
    await tester.tap(clear);
    await tester.pumpAndSettle();
    expect(find.text('A useful study answer.'), findsNothing);
    await tester.ensureVisible(find.text('Withdraw consent'));
    await tester.tap(find.text('Withdraw consent'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('student-ai-question')), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Chat composer stays anchored and pending message is visible while awaiting reply', (tester) async {
    final pending=Completer<Map<String,dynamic>>();
    EduTrackApi.debugRequestOverride=(action,payload)=>pending.future;
    await mountChat(tester);
    await consent(tester);
    final input=find.byKey(const Key('student-ai-question'));
    final history=find.byKey(const Key('student-ai-history'));
    final before=tester.getBottomLeft(input);
    await tester.enterText(input,'Explain arrays');
    await tester.pump();
    await tester.tap(find.widgetWithText(FilledButton,'Send'));
    await tester.pump();
    expect(find.text('Thinking…'),findsOneWidget);
    expect(find.text('Explain arrays'),findsWidgets);
    expect(history,findsOneWidget);
    expect(tester.getBottomLeft(input).dy,closeTo(before.dy,1));
    pending.complete({'reply':List.filled(80,'Study answer').join(' '),'truncated':false});
    await tester.pumpAndSettle();
    expect(find.text('Thinking…'),findsNothing);
    expect(input,findsOneWidget);
    expect(tester.getBottomLeft(input).dy,closeTo(before.dy,1));
    expect(tester.takeException(),isNull);
  });

  testWidgets('Student AI unavailable and shared provider quota are shown safely', (tester) async {
    var calls = 0;
    EduTrackApi.debugRequestOverride = (action, payload) async {
      calls++;
      if (calls == 1) throw Exception('The study assistant is not enabled yet.');
      throw Exception('The shared free AI quota is currently exhausted. Please try again later.');
    };
    await mountChat(tester);
    await consent(tester);
    await send(tester, 'Explain sorting.');
    expect(find.text('The study assistant is not set up yet. Please contact your admin.'), findsOneWidget);
    await send(tester, 'Explain insertion sort.');
    expect(find.text('The shared free AI quota is currently exhausted. Please try again later.'), findsOneWidget);
    expect(calls, 2);
    expect(tester.takeException(), isNull);
  });
}
