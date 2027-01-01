import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';
import 'package:mobile_app/main.dart';
import 'package:mobile_app/staff_workspace.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  Future<Map<String,dynamic>> mock(String action,Map<String,dynamic> payload) async {
    switch(action){
      case 'admin.departments.list':return {'departments':[{r'$id':'d1','department_code':'CSE','department_name':'Computer Science','is_active':true}]};
      case 'admin.students.list':return {'students':[]};
      case 'admin.staff.list':return {'staff':[]};
      case 'admin.activity.list':return {'logs':[],'total':0};
      case 'admin.notices.list':case 'staff.notices.list':case 'student.notices.list':return {'notices':[]};
      case 'staff.classes.list':return {'classes':[]};
      case 'staff.assignments.list':return {'assignments':[]};
      case 'staff.materials.list':case 'student.materials.list':return {'materials':[],'subjects':[]};
      case 'student.dashboard':return {'summary':{}};
      case 'student.attendance.get':return {'records':[],'subjectStats':[]};
      case 'student.assignments.list':return {'pending':[],'submitted':[],'graded':[]};
      case 'student.content.hidden.list':return {'hidden':[]};
      case 'notifications.list':return {'notifications':[]};
      default:throw StateError('Unexpected route $action');
    }
  }
  Future<void> back(WidgetTester t)async{await t.binding.handlePopRoute();await t.pumpAndSettle();}
  void setup(WidgetTester t){
    t.view.physicalSize=const Size(430,1000);t.view.devicePixelRatio=1;
    addTearDown(t.view.resetPhysicalSize);addTearDown(t.view.resetDevicePixelRatio);
    EduTrackApi.debugRequestOverride=mock;
  }
  Future<void> nav(WidgetTester t,String label)async{
    final dest=find.descendant(of:find.byType(NavigationBar),matching:find.text(label));await t.tap(dest.first);await t.pumpAndSettle();
  }
  Future<void> exitOnlyAtRoot(WidgetTester t)async{
    await back(t);expect(find.text('Exit EduTrack?'),findsOneWidget);
    await t.tap(find.text('Cancel'));await t.pumpAndSettle();
    expect(find.text('Exit EduTrack?'),findsNothing);
  }
  testWidgets('Admin Back from direct sections goes Home, not exit; home alone confirms exit',(t)async{
    setup(t);await t.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'fixture',initialPassword:'mock-only',onLogout:(){})));await t.pumpAndSettle();
    for(final label in ['Notifications','Settings']){
      await nav(t,label);await back(t);expect(find.text('Exit EduTrack?'),findsNothing);
      expect(t.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex,0);
    }
    for(final label in ['Departments','Notices']){
      final target=find.text(label).last;await t.ensureVisible(target);await t.tap(target);await t.pumpAndSettle();
      await back(t);expect(find.text('Exit EduTrack?'),findsNothing);
      expect(find.text('Departments'),findsWidgets);
    }
    await exitOnlyAtRoot(t);
  });
  testWidgets('Student Back from tabs and sections returns Home',(t)async{
    setup(t);await t.pumpWidget(const MaterialApp(home:DashboardScreen(role:'Student')));await t.pumpAndSettle();
    for(final label in ['Notifications','Materials','Settings']){
      await nav(t,label);await back(t);expect(find.text('Exit EduTrack?'),findsNothing);
      expect(t.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex,0);
    }
    await exitOnlyAtRoot(t);
  });
  testWidgets('Staff Back from tabs returns Home; home alone confirms exit',(t)async{
    setup(t);await t.pumpWidget(MaterialApp(home:StaffWorkspaceScreen(staffId:'fixture',initialPassword:'mock',onPasswordChanged:(_){},onLogout:(){})));await t.pumpAndSettle();
    for(final label in ['Notifications','Study Materials','Settings']){
      await nav(t,label);await back(t);expect(find.text('Exit EduTrack?'),findsNothing);
      expect(t.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex,0);
    }
    await exitOnlyAtRoot(t);
  });
}
