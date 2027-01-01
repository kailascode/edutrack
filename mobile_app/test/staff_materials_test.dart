import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/staff_workspace.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  testWidgets('Staff Quick Access order and material rename and selected deletion persist through API',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    final items=<Map<String,dynamic>>[
      {r'$id':'m1','title':'Lecture notes','class_id':'cls','attachments':[]},
      {r'$id':'m2','title':'Exam notes','class_id':'cls','attachments':[]},
    ];
    final calls=<String>[];
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'staff.classes.list':return {'classes':[{'id':'cls','className':'CSE A','departmentName':'CSE','academicYear':'2024-2028','students':[],'subjects':[]}]};
        case 'staff.assignments.list':return {'assignments':[]};
        case 'staff.notices.list':return {'notices':[]};
        case 'notifications.list':return {'notifications':[]};
        case 'staff.materials.list':return {'materials':items};
        case 'staff.materials.rename':
          expect(payload,{'id':'m1','title':'Renamed lecture','confirmPassword':'fixture'});
          items.first['title']='Renamed lecture';calls.add(action);return {'material':items.first};
        case 'staff.materials.delete':
          expect(payload['confirmPassword'],'fixture');expect((payload['ids'] as List).toSet(),{'m1','m2'});
          items.clear();calls.add(action);return {'deletedCount':2};
        default:throw StateError('unexpected fixture $action');
      }
    };
    Future<void> tap(Finder f) async{await tester.ensureVisible(f);await tester.tap(f);await tester.pumpAndSettle();}
    await tester.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'fixture',initialPassword:'fixture',onPasswordChanged:(_){},onLogout:(){})));
    await tester.pumpAndSettle();
    final grid=find.byType(GridView);
    final names=['My Class','Assignment','Materials','Notice','Attendance','Notifications','Settings','Complaint Box'];
    for(final name in names)expect(find.descendant(of:grid,matching:find.text(name)),findsOneWidget);
    await tap(find.descendant(of:grid,matching:find.text('Materials')));
    expect(find.text('Upload Study Material'),findsOneWidget);
    await tap(find.byTooltip('Edit Material Name').first);
    await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'Renamed lecture');
    await tap(find.text('Save Name'));
    await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'fixture');
    await tap(find.widgetWithText(FilledButton,'Confirm'));
    expect(find.text('Renamed lecture'),findsOneWidget);
    await tester.longPress(find.text('Renamed lecture'));await tester.pumpAndSettle();
    await tap(find.text('Select All'));
    await tap(find.text('Delete Selected'));
    await tap(find.text('Delete Materials'));
    await tester.enterText(find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)),'fixture');
    await tap(find.widgetWithText(FilledButton,'Confirm'));
    expect(find.text('Renamed lecture'),findsNothing);
    expect(find.text('Exam notes'),findsNothing);
    expect(calls,['staff.materials.rename','staff.materials.delete']);
    expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}