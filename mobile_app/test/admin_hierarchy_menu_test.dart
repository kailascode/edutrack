import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/admin_workspace.dart';
import 'package:mobile_app/edutrack_api.dart';

void main(){
  tearDown(()=>EduTrackApi.debugRequestOverride=null);
  testWidgets('Department and batch menus and class edits are server-confirmed and section-scoped',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;
    addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    final department=<String,dynamic>{r'$id':'d1','department_code':'CSE','department_name':'Computer Science','is_active':true};
    Map<String,dynamic>? batch;
    Map<String,dynamic>? section;
    final calls=<String>[];
    bool blockDepartment=true, stalePreview=true;
    int deleteAttempts=0, previews=0;
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':return {'departments':[department]};
        case 'admin.students.list':return {'students':[]};
        case 'admin.staff.list':return {'staff':[]};
        case 'admin.registration.capabilities':return {'version':'academic-registration-v1'};
        case 'admin.departments.save':
          expect(payload,{'id':'d1','departmentName':'Computer Engineering','departmentCode':'CSE','description':'','isActive':true,'confirmPassword':'mock-only'});
          department['department_name']='Computer Engineering';calls.add(action);return {};
        case 'admin.departments.deletePreview':
          expect(payload,{'departmentId':'d1'});previews++;
          return {'departmentId':'d1','departmentCode':'CSE','departmentName':'Computer Engineering',
            'previewToken':'mock-token-$previews','counts':{'departments':1,'students':2,'attendance':5},
            'blockers':blockDepartment?['Resolve active linked identity first.']:[], 'canDelete':!blockDepartment};
        case 'admin.departments.deleteConfirmed':
          expect(payload,{'departmentId':'d1','departmentCode':'CSE','previewToken':'mock-token-$previews','confirm':true,'confirmPassword':'mock-only','confirmPasswordAgain':'mock-only'});
          deleteAttempts++;
          if(stalePreview)throw const EduTrackRequestException('PREVIEW_STALE','Linked records changed.');
          department['is_active']=false;calls.add(action);return {'deleted':true,'inProgress':false,'departmentId':'d1','deletedCount':8};
        case 'admin.batches.list':return {'batches':batch==null?[]:[batch]};
        case 'admin.batches.save':
          expect(payload['departmentId'],'d1');expect(payload['startYear'],2024);expect(payload['endYear'],batch==null?2028:2029);
          if(batch!=null){expect(payload['id'],'b1');expect(payload['confirmPassword'],'mock-only');}
          batch={'id':'b1','admissionBatch':2024,'startYear':2024,'endYear':payload['endYear'],'label':'2024-'+payload['endYear'].toString(),'studentCount':0,'unassignedCount':0,'legacy':false};
          calls.add(action);return {'batch':batch};
        case 'admin.batches.remove':
          expect(payload,{'batchId':'b1','confirm':true,'confirmPassword':'mock-only'});
          batch=null;calls.add(action);return {};
        case 'admin.batchClasses.list':expect(payload,{'batchId':'b1'});return {'classes':section==null?[]:[section]};
        case 'admin.batchClasses.save':
          expect(payload['batchId'],'b1');expect(payload['className'],section==null?'CSE A':'CSE B');
          if(section!=null){expect(payload['id'],'class1');expect(payload['confirmPassword'],'mock-only');}
          section={'id':'class1','className':payload['className'],'isActive':true,'studentCount':0};calls.add(action);return {'class':section};
        case 'admin.batchClasses.remove':
          expect(payload,{'batchId':'b1','classId':'class1','confirm':true,'confirmPassword':'mock-only'});
          section=null;calls.add(action);return {};
        default:throw StateError('Unexpected fixture $action');
      }
    };
    Future<void> tap(Finder finder) async {await tester.ensureVisible(finder);await tester.tap(finder);await tester.pumpAndSettle();}
    Finder dialogField(int index)=>find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)).at(index);
    Future<void> password()async{await tester.enterText(dialogField(0),'mock-only');if(find.widgetWithText(TextField,'Confirm password').evaluate().isNotEmpty)await tester.enterText(dialogField(1),'mock-only');await tap(find.widgetWithText(FilledButton,'Confirm'));}
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock-only',onLogout:(){})));
    await tester.pumpAndSettle();
    await tap(find.text('Departments'));
    expect(find.byKey(const ValueKey('department-edit-CSE')),findsOneWidget);
    expect(find.byKey(const ValueKey('department-delete-CSE')),findsOneWidget);
    await tap(find.byKey(const ValueKey('department-edit-CSE')));
    await tester.enterText(dialogField(0),'Computer Engineering');
    await tap(find.text('Save Department'));await password();
    expect(department['department_name'],'Computer Engineering');
    await tap(find.text('CSE'));
    await tap(find.text('Add New Batch'));
    await tester.enterText(dialogField(0),'2024');await tester.enterText(dialogField(1),'2028');
    await tap(find.text('Create Batch'));
    await tap(find.text('2024-2028'));
    await tap(find.text('Add Class'));
    await tester.enterText(dialogField(0),'CSE A');
    await tap(find.widgetWithText(FilledButton,'Add Class').last);
    expect(find.text('CSE A'),findsOneWidget);
    await tap(find.byTooltip('Class options'));await tap(find.text('Edit'));await tester.enterText(dialogField(0),'CSE B');await tap(find.text('Save Class'));await password();
    expect(find.text('CSE B'),findsOneWidget);
    await tap(find.byTooltip('Class options'));await tap(find.text('Remove'));await tap(find.widgetWithText(FilledButton,'Remove'));await password();
    expect(find.text('CSE B'),findsNothing);
    await tap(find.byIcon(Icons.arrow_back));
    await tap(find.byTooltip('Batch options'));await tap(find.text('Edit'));
    await tester.enterText(dialogField(1),'2029');await tap(find.text('Save Batch'));await password();
    expect(find.text('2024-2029'),findsOneWidget);
    await tap(find.byTooltip('Batch options'));await tap(find.text('Delete'));
    await tap(find.text('Delete Batch'));await password();
    expect(find.text('2024-2029'),findsNothing);
    await tap(find.byIcon(Icons.arrow_back));
    await tap(find.byKey(const ValueKey('department-delete-CSE')));
    final deleteButton=find.widgetWithText(FilledButton,'Permanently delete');
    expect(find.text('Permanently delete CSE?'),findsOneWidget);
    expect(find.text('Deletion blocked'),findsOneWidget);
    expect(find.textContaining('Resolve active linked identity first'),findsOneWidget);
    expect(tester.widget<FilledButton>(deleteButton).onPressed,isNull);
    expect(deleteAttempts,0);
    blockDepartment=false;
    await tap(find.text('Refresh preview'));
    expect(find.text('Attendance records'),findsOneWidget);
    expect(find.text('5'),findsOneWidget);
    expect(find.byType(TextField),findsNWidgets(3));
    expect(tester.widget<TextField>(dialogField(1)).obscureText,isTrue);
    expect(tester.widget<TextField>(dialogField(2)).obscureText,isTrue);
    await tester.enterText(dialogField(0),'wrong');
    await tester.enterText(dialogField(1),'mock-only');await tester.enterText(dialogField(2),'mismatch');await tester.pumpAndSettle();
    expect(find.text('Passwords do not match'),findsOneWidget);
    expect(tester.widget<FilledButton>(deleteButton).onPressed,isNull);
    expect(deleteAttempts,0);
    await tester.enterText(dialogField(0),'CSE');await tester.enterText(dialogField(2),'mock-only');await tester.pumpAndSettle();
    await tap(deleteButton);
    expect(deleteAttempts,1);
    expect(find.textContaining('Linked records changed'),findsOneWidget);
    expect(department['is_active'],isTrue);
    stalePreview=false;
    await tap(find.text('Refresh preview'));
    expect(tester.widget<TextField>(dialogField(1)).controller!.text,isEmpty);
    await tester.enterText(dialogField(0),'CSE');await tester.enterText(dialogField(1),'mock-only');await tester.enterText(dialogField(2),'mock-only');await tester.pumpAndSettle();
    await tap(deleteButton);
    expect(find.text('CSE'),findsNothing);
    expect(deleteAttempts,2);
    expect(calls,['admin.departments.save','admin.batches.save','admin.batchClasses.save','admin.batchClasses.save','admin.batchClasses.remove','admin.batches.save','admin.batches.remove','admin.departments.deleteConfirmed']);
    expect(tester.takeException(),isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
  testWidgets('Permanent deletion remains pending, retries the same authorized job and refreshes only on completion',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    final department={r'$id':'d1','department_code':'CSE','department_name':'Computer Science','is_active':true};
    var starts=0,continues=0,previews=0;bool done=false,started=false;
    Map<String,dynamic> status({bool retry=false,bool deleted=false,int completed=0,String phase='drain'})=>{
      'departmentId':'d1','departmentCode':'CSE','jobId':'job1','deleted':deleted,'inProgress':!deleted,
      'needsRetry':retry,'phase':phase,'counts':{'departments':1,'students':2,'attendance':5},'completedCount':completed,'totalCount':8,
      'message':retry?'Simulated provider outage. Resume from the last confirmed step.':'',
    };
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':return {'departments':done?[]:[department]};
        case 'admin.students.list':return {'students':[]};
        case 'admin.staff.list':return {'staff':[]};
        case 'admin.departments.deletePreview':
          expect(payload,{'departmentId':'d1'});previews++;
          if(started)return status(retry:true,completed:2,phase:'deleteAccounts');
          return {'departmentId':'d1','departmentCode':'CSE','counts':{'departments':1,'students':2,'attendance':5},'canDelete':true,'blockers':[], 'previewToken':'token$previews'};
        case 'admin.departments.deleteConfirmed':
          starts++;expect(payload['departmentId'],'d1');expect(payload['confirmPassword'],payload['confirmPasswordAgain']);expect(payload['previewToken'],'token$previews');
          if(payload['confirmPassword']=='wrong')throw const EduTrackRequestException('INVALID_PASSWORD','Incorrect password.');
          expect(payload['confirmPassword'],'mock-only');started=true;return status();
        case 'admin.departments.deleteContinue':
          expect(payload,{'departmentId':'d1','jobId':'job1'});continues++;
          if(continues==1)return status(retry:true,completed:2,phase:'deleteAccounts');
          if(continues==2)return status(completed:7,phase:'finalize');
          done=true;return status(deleted:true,completed:8,phase:'completed');
        default:throw StateError('Unexpected operation $action');
      }
    };
    Future<void> tap(Finder f)async{await tester.ensureVisible(f);await tester.tap(f);await tester.pump();await tester.pump(const Duration(milliseconds:400));}
    Finder field(int i)=>find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)).at(i);
    Future<void> confirm(String password)async{
      await tester.enterText(field(0),'CSE');await tester.enterText(field(1),password);await tester.enterText(field(2),password);await tester.pump();
      await tap(find.widgetWithText(FilledButton,'Permanently delete'));
    }
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'mock-only',onLogout:(){})));await tester.pumpAndSettle();
    await tap(find.text('Departments'));await tap(find.byKey(const ValueKey('department-delete-CSE')));
    await confirm('wrong');expect(find.textContaining('Incorrect password'),findsOneWidget);expect(continues,0);expect(done,isFalse);
    await tap(find.text('Refresh preview'));await confirm('mock-only');
    expect(find.text('Deletion in progress: CSE'),findsOneWidget);expect(find.text('0 of 8 confirmed steps'),findsOneWidget);expect(done,isFalse);
    expect(find.widgetWithText(FilledButton,'Permanently delete'),findsNothing);
    await tester.pump(const Duration(seconds:2));await tester.pump();
    expect(find.text('2 of 8 confirmed steps'),findsOneWidget);expect(find.textContaining('Simulated provider outage'),findsOneWidget);
    expect(find.text('Retry deletion'),findsOneWidget);expect(continues,1);expect(done,isFalse);
    await tester.pump(const Duration(seconds:3));expect(continues,1);
    await tap(find.text('Pause and close'));expect(find.text('Pending deletion: CSE'),findsOneWidget);
    await tap(find.text('Resume deletion'));expect(find.text('Retry deletion'),findsOneWidget);
    await tester.pump(const Duration(seconds:3));expect(continues,1);
    await tap(find.text('Retry deletion'));expect(find.text('7 of 8 confirmed steps'),findsOneWidget);expect(done,isFalse);
    await tester.pump(const Duration(seconds:2));await tester.pumpAndSettle();
    expect(done,isTrue);expect(starts,2);expect(continues,3);
    expect(find.byKey(const ValueKey('department-delete-CSE')),findsNothing);expect(find.text('Department CSE deleted.'),findsOneWidget);
    expect(tester.takeException(),isNull);await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('Admin restart discovers only a pending confirmed deletion before resuming',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    var statusCalls=0,continueCalls=0;bool done=false;
    Map<String,dynamic> pending({bool deleted=false})=>{'departmentId':'d1','departmentCode':'CSE','jobId':'job1','deleted':deleted,'inProgress':!deleted,
      'needsRetry':false,'phase':deleted?'completed':'deleteRows','counts':{'departments':1,'students':2},'completedCount':deleted?3:2,'totalCount':3,'message':''};
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':case 'admin.students.list':case 'admin.staff.list':
          if(!done)throw const EduTrackRequestException('DEPARTMENT_MAINTENANCE','EduTrack paused.');
          return {action.split('.')[1]:[]};
        case 'admin.departments.deleteStatus':statusCalls++;expect(payload,{});return pending();
        case 'admin.departments.deletePreview':expect(payload,{'departmentId':'d1'});return pending();
        case 'admin.departments.deleteContinue':expect(payload,{'departmentId':'d1','jobId':'job1'});continueCalls++;done=true;return pending(deleted:true);
        default:throw StateError('Unexpected operation $action');
      }
    };
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'',onLogout:(){})));await tester.pumpAndSettle();
    expect(statusCalls,1);expect(find.text('Pending deletion: CSE'),findsOneWidget);expect(continueCalls,0);
    await tester.tap(find.text('Resume deletion'));await tester.pumpAndSettle();
    expect(find.text('Continue deletion'),findsOneWidget);await tester.pump(const Duration(seconds:4));expect(continueCalls,0);
    await tester.tap(find.text('Continue deletion'));await tester.pumpAndSettle();
    expect(continueCalls,1);expect(done,isTrue);expect(find.text('Department CSE deleted.'),findsOneWidget);
    expect(find.text('Pending deletion: CSE'),findsNothing);expect(tester.takeException(),isNull);await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('Another Admin must explicitly recover audited ownership before continuing the same job',(tester)async{
    tester.view.physicalSize=const Size(430,1000);tester.view.devicePixelRatio=1;addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
    var takeovers=0,continues=0,statusCalls=0;bool own=false,done=false;
    Map<String,dynamic> pending({bool busy=false,bool deleted=false})=>{
      'departmentId':'d1','departmentCode':'CSE','departmentName':'Computer Science','jobId':'original-job','deleted':deleted,'inProgress':!deleted,
      'canTakeover':!own,'ownerStatus':own?'active-session':'unavailable','maintenance':!own,
      'needsRetry':busy,'phase':deleted?'completed':'deleteRows','counts':{'departments':1,'students':2},'completedCount':deleted?3:2,'totalCount':3,
      'message':busy?'A deletion worker is still active. No ownership was changed.':''};
    EduTrackApi.debugRequestOverride=(action,payload)async{
      switch(action){
        case 'admin.departments.list':case 'admin.students.list':case 'admin.staff.list':
          if(!done)throw const EduTrackRequestException('DEPARTMENT_MAINTENANCE','EduTrack paused.');return {action.split('.')[1]:[]};
        case 'admin.departments.deleteStatus':statusCalls++;expect(payload,{});return pending();
        case 'admin.departments.deleteTakeover':
          takeovers++;expect(payload['departmentId'],'d1');expect(payload['departmentCode'],'CSE');expect(payload['jobId'],'original-job');
          expect(payload['confirmTakeover'],isTrue);expect(payload['confirmPasswordAgain'],payload['confirmPassword']);
          if(takeovers==1)throw const EduTrackRequestException('INVALID_PASSWORD','Incorrect password.');
          expect(payload['confirmPassword'],'mock-only');
          if(takeovers==2)throw const EduTrackRequestException('CONFLICT','Ownership changed. Refresh and review again.');
          if(takeovers==3)return pending(busy:true);
          own=true;return pending();
        case 'admin.departments.deletePreview':expect(own,isTrue);expect(payload,{'departmentId':'d1'});return pending();
        case 'admin.departments.deleteContinue':expect(own,isTrue);expect(payload,{'departmentId':'d1','jobId':'original-job'});continues++;done=true;return pending(deleted:true);
        default:throw StateError('Unexpected operation $action');
      }
    };
    Future<void> tap(Finder f)async{await tester.ensureVisible(f);await tester.tap(f);await tester.pumpAndSettle();}
    Finder field(int i)=>find.descendant(of:find.byType(AlertDialog),matching:find.byType(TextField)).at(i);
    final takeoverButton=find.widgetWithText(FilledButton,'Take over confirmed job');
    Future<void> authorize(String password)async{
      await tap(find.byType(CheckboxListTile));await tester.enterText(field(0),'CSE');await tester.enterText(field(1),password);await tester.enterText(field(2),password);await tester.pumpAndSettle();
      await tap(takeoverButton);
    }
    await tester.pumpWidget(MaterialApp(home:AdminWorkspaceScreen(adminId:'mock',initialPassword:'',onLogout:(){})));await tester.pumpAndSettle();
    expect(statusCalls,1);expect(find.text('Review ownership recovery'),findsOneWidget);expect(find.text('Resume deletion'),findsNothing);expect(takeovers,0);expect(continues,0);
    await tap(find.text('Review ownership recovery'));
    expect(find.textContaining('Original Admin account is unavailable'),findsOneWidget);expect(find.text('Job: original-job'),findsOneWidget);
    expect(tester.widget<TextField>(field(1)).obscureText,isTrue);expect(tester.widget<TextField>(field(2)).obscureText,isTrue);
    await tester.enterText(field(0),'wrong');await tester.enterText(field(1),'mock-only');await tester.enterText(field(2),'mismatch');await tester.pumpAndSettle();
    expect(tester.widget<FilledButton>(takeoverButton).onPressed,isNull);expect(takeovers,0);
    await authorize('wrong');expect(takeovers,1);expect(find.textContaining('Incorrect password'),findsOneWidget);expect(own,isFalse);expect(continues,0);
    await tap(find.text('Refresh status'));await authorize('mock-only');expect(takeovers,2);expect(find.textContaining('Ownership changed'),findsOneWidget);expect(own,isFalse);
    await tap(find.text('Refresh status'));await authorize('mock-only');expect(takeovers,3);expect(find.textContaining('No ownership was changed'),findsOneWidget);expect(own,isFalse);
    expect(tester.widget<FilledButton>(takeoverButton).onPressed,isNull);expect(continues,0);
    await tap(find.text('Refresh status'));await authorize('mock-only');expect(takeovers,4);expect(own,isTrue);
    expect(find.textContaining('recorded in the Admin audit log'),findsOneWidget);
    await tester.pump(const Duration(seconds:5));expect(continues,0);
    await tap(find.text('Return to pending job'));expect(find.text('Resume deletion'),findsOneWidget);expect(continues,0);
    await tap(find.text('Resume deletion'));expect(find.text('Continue deletion'),findsOneWidget);expect(continues,0);
    await tap(find.text('Continue deletion'));expect(continues,1);expect(done,isTrue);expect(find.text('Department CSE deleted.'),findsOneWidget);
    expect(tester.takeException(),isNull);await tester.pumpWidget(const SizedBox.shrink());
  });

}
