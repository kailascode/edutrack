import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/edutrack_api.dart';

const requiredPassword = EduTrackRequestException('MUTATION_PASSWORD_REQUIRED', 'Password required.');
const invalidPassword = EduTrackRequestException('MUTATION_PASSWORD_INVALID', 'Wrong password.');

void main() {
  tearDown(() => EduTrackApi.debugRequestOverride = null);

  test('Explicit password-required response retries a snapshot exactly once with fresh confirmation', () async {
    final payload = <String, dynamic>{'id': 'fixture', 'detail': {'field': 'original'}};
    final seen = <Map<String,dynamic>>[];
    var prompts = 0;
    Future<Map<String,dynamic>> send(Map<String,dynamic> body) async {
      seen.add(body);
      if (!body.containsKey('confirmPassword')) throw requiredPassword;
      return {'saved': true};
    }
    for (var i=0; i<2; i++) {
      final result=await EduTrackApi.requestWithMutationConfirmation(
        payload: payload, send:send, promptPassword:() async => 'fixture-${++prompts}',
      );
      expect(result, {'saved': true});
    }
    expect(prompts, 2);
    expect(seen, [
      payload, {...payload, 'confirmPassword':'fixture-1'},
      payload, {...payload, 'confirmPassword':'fixture-2'},
    ]);
    expect(payload.containsKey('confirmPassword'),isFalse);
  });

  test('Cancel and invalid password never trigger further retries',()async {
    var calls=0;
    await expectLater(EduTrackApi.requestWithMutationConfirmation(
      payload: {}, send:(_)async {calls++;throw requiredPassword;},promptPassword:()async=>null,
    ), throwsA(isA<EduTrackRequestException>().having((e)=>e.code,'code','MUTATION_CANCELLED')));
    expect(calls,1);
    for (final failure in [invalidPassword, requiredPassword]) {
      calls=0;var prompts=0;
      await expectLater(EduTrackApi.requestWithMutationConfirmation(
        payload:{},send:(_)async{if(++calls==1)throw requiredPassword;throw failure;},
        promptPassword:()async{prompts++;return 'wrong';},
      ), throwsA(same(failure)));
      expect(calls,2);
      expect(prompts,1);
    }
  });

  test('Already supplied password and unrelated errors are preserved without prompts',()async {
    Future<String?> prompt()async { fail('Unexpected prompt'); }
    await expectLater(EduTrackApi.requestWithMutationConfirmation(
      payload:{'confirmPassword':''},send:(_)async=>throw requiredPassword,promptPassword:prompt,
    ),throwsA(same(requiredPassword)));
    await expectLater(EduTrackApi.requestWithMutationConfirmation(
      payload:{},send:(_)async=>throw invalidPassword,promptPassword:prompt,
    ),throwsA(same(invalidPassword)));
    expect(await EduTrackApi.requestWithMutationConfirmation(
      payload:{},send:(_)async=>{'items':[]},promptPassword:prompt,
    ),{'items':[]});
  });

  for(final cancel in [false,true]) {
    testWidgets(cancel?'Masked current password dialog cancel never sends mutation':'Real API client masks password and retries fixture request after confirmation',(tester)async{
      final seen=<Map<String,dynamic>>[];
      Object? failure;
      Map<String,dynamic>? result;
      EduTrackApi.debugRequestOverride=(action,payload)async{
        expect(action,'fixture.edit');
        seen.add(payload);
        if (!payload.containsKey('confirmPassword'))throw requiredPassword;
        expect(payload['confirmPassword'],'fixture-password');
        return {'saved':true};
      };
      await tester.pumpWidget(MaterialApp(
        navigatorKey: EduTrackApi.navigatorKey,
        home: Scaffold(body: Center(child: FilledButton(
          child:const Text('Edit fixture'),
          onPressed:()async{
            try{result=await EduTrackApi.instance.request('fixture.edit',payload:{'id':'x'});}
            catch(e){failure=e;}
          },
        ))),
      ));
      await tester.tap(find.text('Edit fixture'));
      await tester.pumpAndSettle();
      expect(seen.length,1);
      expect(find.text('Confirm your password'),findsOneWidget);
      final field=find.byType(TextField);
      expect(tester.widget<TextField>(field).obscureText,isTrue);
      if(cancel) {
        await tester.tap(find.text('Cancel'));
      } else {
        await tester.enterText(field,'fixture-password');
        await tester.tap(find.text('Confirm'));
      }
      await tester.pumpAndSettle();
      expect(find.text('Confirm your password'),findsNothing);
      if(cancel) {
        expect(seen.length,1);
        expect(failure,isA<EduTrackRequestException>().having((e)=>e.code,'code','MUTATION_CANCELLED'));
      } else {
        expect(seen,[{'id':'x'},{'id':'x','confirmPassword':'fixture-password'}]);
        expect(failure,isNull);
        expect(result,{'saved':true});
      }
      expect(tester.takeException(),isNull);
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
}
