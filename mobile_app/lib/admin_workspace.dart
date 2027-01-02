import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:file_picker/file_picker.dart';

import 'admin_excel_import.dart';
import 'edutrack_api.dart';
import 'complaint_box.dart';

const Color adminBlue = Color(0xFF3449A5);
const Color adminBg = Color(0xFFF5F7FC);
const Color adminText = Color(0xFF202B45);

final List<_AdminNotice> _sharedAdminNotices = [];

final Map<String, String> _sharedAdminHods = {};

class AdminStudent {
  final String name, roll, email, phone, parentPhone, department, batch;
  const AdminStudent({
    required this.name,
    required this.roll,
    required this.email,
    required this.phone,
    required this.parentPhone,
    required this.department,
    required this.batch,
  });
}

class AdminStaff {
  final String name, staffId, email, phone, department;
  const AdminStaff({
    required this.name,
    required this.staffId,
    required this.email,
    required this.phone,
    required this.department,
  });
}

class _TemporaryCredential {
  final String password;
  final DateTime expiresAt;
  const _TemporaryCredential(this.password, this.expiresAt);
  bool get expired => !DateTime.now().isBefore(expiresAt);
  Duration get remaining => expiresAt.difference(DateTime.now());
}

class _AdminNotice {
  final String id, title, fileName, createdAt;
  _AdminNotice(this.id, this.title, this.fileName, this.createdAt);
}

class _AdminEvent {
  final String id, title, details, createdAt;
  _AdminEvent(this.id, this.title, this.details, this.createdAt);
}

class AdminWorkspaceScreen extends StatefulWidget {
  final String adminId;
  final String initialPassword;
  final VoidCallback onLogout;
  const AdminWorkspaceScreen({
    super.key,
    required this.adminId,
    required this.initialPassword,
    required this.onLogout,
  });

  @override
  State<AdminWorkspaceScreen> createState() => _AdminWorkspaceScreenState();
}

class _ImportDestination {
  final String department,departmentId,classId,className;
  final int admissionYear;
  const _ImportDestination({required this.department,required this.departmentId,required this.admissionYear,required this.classId,required this.className});
}

// Keep all three dependent choices in the same dialog. In-flight responses
// are discarded when a parent selection changes or the dialog is closed.
class _ImportDestinationDialog extends StatefulWidget {
  final List<Map<String,dynamic>> departments;
  const _ImportDestinationDialog({required this.departments});
  @override
  State<_ImportDestinationDialog> createState() => _ImportDestinationDialogState();
}

class _ImportDestinationDialogState extends State<_ImportDestinationDialog> {
  String? _departmentId, _batchId, _classId;
  List<Map<String,dynamic>> _batches = [], _classes = [];
  String? _batchError, _classError;
  bool _loadingBatches = false, _loadingClasses = false;
  int _batchGeneration = 0, _classGeneration = 0;

  String _value(Map<String,dynamic> row, String key) => row[key]?.toString() ?? '';
  List<Map<String,dynamic>> _rows(dynamic value) => value is List
      ? value.whereType<Map>().map((row) => Map<String,dynamic>.from(row)).toList() : [];
  Map<String,dynamic>? _selected(List<Map<String,dynamic>> rows, String idKey, String? id) {
    for (final row in rows) {
      if (id != null && _value(row,idKey) == id) return row;
    }
    return null;
  }

  Future<void> _selectDepartment(String? id) async {
    final generation = ++_batchGeneration;
    ++_classGeneration;
    setState(() {
      _departmentId=id; _batchId=null; _classId=null;
      _batches=[]; _classes=[]; _batchError=null; _classError=null;
      _loadingBatches=id!=null; _loadingClasses=false;
    });
    if (id==null) return;
    try {
      final response=await EduTrackApi.instance.request('admin.batches.list',payload:{'departmentId':id});
      if (!mounted || generation!=_batchGeneration) return;
      setState(() { _batches=_rows(response['batches']).where((row)=>
        _value(row,'id').isNotEmpty && row['isActive']!=false && row['legacy']!=true &&
        int.tryParse((row['admissionBatch']??row['startYear']).toString())!=null).toList();
        _loadingBatches=false;
      });
    } catch(e) {
      if (!mounted || generation!=_batchGeneration) return;
      setState(() { _batchError='Could not load batches: ${e is EduTrackRequestException?e.message:e}'; _loadingBatches=false; });
    }
  }

  Future<void> _selectBatch(String? id) async {
    final generation=++_classGeneration;
    setState(() {
      _batchId=id; _classId=null; _classes=[]; _classError=null;
      _loadingClasses=id!=null;
    });
    if (id==null) return;
    try {
      final response=await EduTrackApi.instance.request('admin.batchClasses.list',payload:{'batchId':id});
      if (!mounted || generation!=_classGeneration) return;
      setState(() { _classes=_rows(response['classes']).where((row)=>
        _value(row,'id').isNotEmpty && row['isActive']==true).toList(); _loadingClasses=false; });
    } catch(e) {
      if (!mounted || generation!=_classGeneration) return;
      setState(() { _classError='Could not load classes: ${e is EduTrackRequestException?e.message:e}'; _loadingClasses=false; });
    }
  }

  Widget _selector({required String label,required String keyName,required String hint,
    required List<Map<String,dynamic>> rows,required String idKey,required String labelKey,
    required String? value,required ValueChanged<String?>? onChanged}) {
    // Deduplicate by database ID so malformed responses cannot trigger a
    // DropdownButton duplicate-value assertion.
    final unique={for(final row in rows) if(_value(row,idKey).isNotEmpty) _value(row,idKey):row};
    return InputDecorator(
      decoration: InputDecoration(labelText:label,border:const OutlineInputBorder()),
      child: DropdownButtonHideUnderline(child:DropdownButton<String>(
        key:ValueKey(keyName), isExpanded:true, value:unique.containsKey(value)?value:null,
        hint:Text(hint), onChanged:onChanged,
        items:unique.entries.map((entry)=>DropdownMenuItem<String>(value:entry.key,
          child:Text(_value(entry.value,labelKey),overflow:TextOverflow.ellipsis))).toList(),
      )),
    );
  }

  Widget _feedback({required bool loading,required String loadingText,required String? error,
    required bool empty,required String emptyText,required VoidCallback retry}) {
    if (loading) return Padding(padding:const EdgeInsets.only(top:8),child:Column(crossAxisAlignment:CrossAxisAlignment.start,
      children:[Text(loadingText),const SizedBox(height:6),const LinearProgressIndicator()]));
    if (error!=null) return Padding(padding:const EdgeInsets.only(top:8),child:Column(crossAxisAlignment:CrossAxisAlignment.start,
      children:[Text(error,style:TextStyle(color:Theme.of(context).colorScheme.error)),TextButton.icon(onPressed:retry,icon:const Icon(Icons.refresh),label:const Text('Retry'))]));
    return empty?Padding(padding:const EdgeInsets.only(top:8),child:Text(emptyText)):const SizedBox.shrink();
  }

  @override
  Widget build(BuildContext context) {
    final department=_selected(widget.departments,r'$id',_departmentId);
    final batch=_selected(_batches,'id',_batchId);
    final section=_selected(_classes,'id',_classId);
    final admissionYear=int.tryParse((batch?['admissionBatch']??batch?['startYear']).toString());
    final canContinue=department!=null && batch!=null && section!=null && admissionYear!=null && !_loadingBatches && !_loadingClasses;
    return AlertDialog(
      title:const Text('Excel import destination'),
      content:SizedBox(width:420,child:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,crossAxisAlignment:CrossAxisAlignment.start,children:[
        const Text('Select the department, admission batch and class for the students in your Excel file.'),
        const SizedBox(height:16),
        _selector(label:'Department',keyName:'excel-import-department',hint:'Choose department',rows:widget.departments,
          idKey:r'$id',labelKey:'department_code',value:_departmentId,onChanged:widget.departments.isEmpty?null:_selectDepartment),
        if(widget.departments.isEmpty) const Padding(padding:EdgeInsets.only(top:8),child:Text('No active departments. Create a department and class first.')),
        const SizedBox(height:16),
        _selector(label:'Batch',keyName:'excel-import-batch',hint:'Choose batch',rows:_batches,idKey:'id',labelKey:'label',
          value:_batchId,onChanged:_loadingBatches||_batches.isEmpty?null:_selectBatch),
        _feedback(loading:_loadingBatches,loadingText:'Loading available batches…',error:_batchError,
          empty:_departmentId!=null&&_batches.isEmpty,emptyText:'No registered active batches. Create a batch and class first.',retry:()=>_selectDepartment(_departmentId)),
        const SizedBox(height:16),
        _selector(label:'Class',keyName:'excel-import-class',hint:'Choose class',rows:_classes,idKey:'id',labelKey:'className',
          value:_classId,onChanged:_loadingClasses||_classes.isEmpty?null:(id)=>setState(()=>_classId=id)),
        _feedback(loading:_loadingClasses,loadingText:'Loading available classes…',error:_classError,
          empty:_batchId!=null&&_classes.isEmpty,emptyText:'No active classes in this batch. Add a class first.',retry:()=>_selectBatch(_batchId)),
      ]))),
      actions:[TextButton(onPressed:()=>Navigator.pop(context),child:const Text('Cancel')),
        FilledButton(onPressed:!canContinue?null:()=>Navigator.pop(context,_ImportDestination(
          department:_value(department,'department_code'),departmentId:_departmentId!,admissionYear:admissionYear,
          classId:_classId!,className:_value(section,'className'))),child:const Text('Choose Excel file'))],
    );
  }
}

// The server supplies a fresh dependency preview and verifies the exact
// department code, both password entries and a matching preview token before
// any permanent deletion. Never fall back to a client-side cascade.
class _DepartmentDeleteDialog extends StatefulWidget {
  final String departmentId, departmentCode;
  final ValueChanged<Map<String,dynamic>?> onJobStatus;
  const _DepartmentDeleteDialog({required this.departmentId,required this.departmentCode,required this.onJobStatus});
  @override
  State<_DepartmentDeleteDialog> createState()=>_DepartmentDeleteDialogState();
}

class _DepartmentDeleteDialogState extends State<_DepartmentDeleteDialog> {
  final _code=TextEditingController(), _password=TextEditingController(), _again=TextEditingController();
  Map<String,dynamic>? _preview, _job;
  String? _error;
  bool _loading=true, _busy=false, _autoContinue=false;
  int _generation=0;
  Timer? _continuation;

  @override
  void initState(){super.initState();_loadPreview();}
  @override
  void dispose(){_continuation?.cancel();_code.clear();_password.clear();_again.clear();_code.dispose();_password.dispose();_again.dispose();super.dispose();}

  String _detail(Object e)=>e is EduTrackRequestException?e.message:e.toString();
  void _clearCredentials(){_code.clear();_password.clear();_again.clear();}
  void _stopContinuation(){_continuation?.cancel();_continuation=null;_autoContinue=false;}
  bool get _hasJob=>_job?['inProgress']==true;
  bool get _needsRetry=>_job?['needsRetry']==true || (_hasJob && _error!=null);
  bool get _canDelete=>!_hasJob&&_preview?['canDelete']==true && (_preview?['blockers'] as List?)?.isEmpty==true;
  bool get _matched=>_code.text==widget.departmentCode&&_password.text.isNotEmpty&&_password.text==_again.text;

  // Only an explicit server completion for this department can dismiss with
  // success. A running, retryable, failed, or ambiguous response never does.
  void _acceptJob(Map<String,dynamic> result,{required bool continueAutomatically}){
    if(result['departmentId']!=widget.departmentId ||
        (result['departmentCode']!=null&&result['departmentCode']!=widget.departmentCode) ||
        result['deleted'] is! bool || result['inProgress'] is! bool){
      throw const FormatException('Deletion status could not be verified.');
    }
    if(result['deleted']==true&&result['inProgress']==false){
      _stopContinuation();widget.onJobStatus(null);Navigator.pop(context,true);return;
    }
    if(result['inProgress']==true&&result['deleted']==false){
      if(result['canTakeover']==true)throw const FormatException('This job belongs to another administrator. Review ownership recovery instead.');
      if(result['jobId'] is! String||(result['jobId'] as String).isEmpty||result['counts'] is! Map){
        throw const FormatException('The pending deletion job status was incomplete.');
      }
      if(result['departmentCode']==null)result={...result,'departmentCode':widget.departmentCode};
      final retry=result['needsRetry']==true;
      setState((){_job=result;_preview=null;_error=null;_loading=false;_busy=false;_autoContinue=continueAutomatically&&!retry;_clearCredentials();});
      widget.onJobStatus(result);
      if(_autoContinue)_scheduleContinuation();
      return;
    }
    if(result['deleted']==false&&result['inProgress']==false&&result['phase']=='failed'){
      _stopContinuation();widget.onJobStatus(null);
      setState((){_job=null;_preview=null;_loading=false;_busy=false;_clearCredentials();
        _error=(result['message']?.toString().isNotEmpty==true?result['message']:'Deletion stopped before permanent cleanup.').toString()+' Refresh and review a new preview.';});
      return;
    }
    throw const FormatException('Deletion status could not be verified.');
  }

  Future<void> _loadPreview() async {
    final generation=++_generation;_stopContinuation();
    setState((){_loading=true;_error=null;_preview=null;_clearCredentials();});
    try{
      final preview=await EduTrackApi.instance.request('admin.departments.deletePreview',payload:{'departmentId':widget.departmentId});
      if(!mounted||generation!=_generation)return;
      if(preview['inProgress']==true||preview['deleted']==true||preview['phase']=='failed'){
        // Discovering a saved job is read-only. Wait for explicit Resume.
        _acceptJob(preview,continueAutomatically:false);return;
      }
      if(preview['departmentId']!=widget.departmentId || preview['departmentCode']!=widget.departmentCode ||
          preview['counts'] is! Map || preview['blockers'] is! List || preview['canDelete'] is! bool){
        throw const FormatException('Department details changed or the preview was incomplete. Close and reopen the department list.');
      }
      if(preview['canDelete']==true && (preview['previewToken'] is! String || (preview['previewToken'] as String).isEmpty)){
        throw const FormatException('The server did not return a valid deletion preview.');
      }
      setState((){_preview=preview;_job=null;_loading=false;});
      widget.onJobStatus(null);
    }catch(e){if(mounted&&generation==_generation)setState((){_error=_detail(e);_loading=false;});}
  }

  Future<void> _delete() async {
    if(!_canDelete||!_matched||_loading||_busy)return;
    final payload=<String,dynamic>{'departmentId':widget.departmentId,'departmentCode':_code.text,'previewToken':_preview!['previewToken'],
      'confirm':true,'confirmPassword':_password.text,'confirmPasswordAgain':_again.text};
    setState((){_busy=true;_clearCredentials();});
    try{
      final result=await EduTrackApi.instance.request('admin.departments.deleteConfirmed',payload:payload);
      if(!mounted)return;
      _acceptJob(result,continueAutomatically:true);
    }catch(e){
      if(mounted)setState((){_busy=false;_preview=null;_error='Department deletion not confirmed: ${_detail(e)}. Refresh the preview before retrying.';});
    }finally{payload.remove('confirmPassword');payload.remove('confirmPasswordAgain');}
  }

  void _scheduleContinuation(){
    _continuation?.cancel();
    if(!_autoContinue||!_hasJob||_busy)return;
    _continuation=Timer(const Duration(seconds:2),(){if(mounted&&_autoContinue)_continueJob();});
  }

  Future<void> _continueJob() async {
    if(_busy||_loading||!_hasJob)return;
    _continuation?.cancel();
    final jobId=_job!['jobId'];
    setState((){_busy=true;_error=null;_autoContinue=true;});
    try{
      final result=await EduTrackApi.instance.request('admin.departments.deleteContinue',payload:{'departmentId':widget.departmentId,'jobId':jobId});
      if(!mounted)return;
      if(result['jobId']!=jobId)throw const FormatException('The server returned a different deletion job.');
      _acceptJob(result,continueAutomatically:true);
    }catch(e){
      if(mounted){_stopContinuation();setState((){_busy=false;_error='Deletion is not confirmed complete: ${_detail(e)}. Continue the same pending job when ready.';});}
    }
  }

  String _phaseLabel(String phase){
    const labels={'drain':'Waiting for existing operations','verifyAccounts':'Verifying linked accounts','verifyFiles':'Verifying linked files',
      'verifyAborted':'Verifying previous uploads','deleteAccounts':'Removing confirmed accounts','deleteFiles':'Removing confirmed files',
      'deleteRows':'Removing confirmed records','finalize':'Finalizing and recording the deletion','completed':'Completed','failed':'Stopped'};
    return labels[phase]??'Processing the confirmed deletion';
  }

  String _countLabel(String key){
    const labels={'departments':'Departments','classes':'Classes / batch records','subjects':'Subjects','students':'Students','staff':'Staff',
      'class_assignments':'Class assignments','staff_class_selections':'Staff class selections','attendance':'Attendance records','assignments':'Assignments',
      'submissions':'Assignment submissions','notices':'Notices','study_materials':'Study materials','notifications':'Notifications'};
    if(labels.containsKey(key))return labels[key]!;
    final text=key.replaceAll('_',' ');
    return text.isEmpty?'Other linked records':text[0].toUpperCase()+text.substring(1);
  }

  @override
  Widget build(BuildContext context){
    final counts=(_job?['counts']??_preview?['counts']) as Map? ?? {};
    final blockers=_preview?['blockers'] as List? ?? [];
    final cleanupSteps=_preview?['cleanupSteps'] as List? ?? [];
    final completed=(_job?['completedCount'] as num?)?.toInt()??0;
    final total=(_job?['totalCount'] as num?)?.toInt()??0;
    final progress=total>0?(completed/total).clamp(0.0,1.0).toDouble():null;
    return PopScope(canPop:!_busy&&!_hasJob,child:AlertDialog(
      title:Text(_hasJob?'Deletion in progress: ${widget.departmentCode}':'Permanently delete ${widget.departmentCode}?'),
      content:SizedBox(width:420,child:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,crossAxisAlignment:CrossAxisAlignment.start,children:[
        const Text('This action permanently removes the department and the linked records listed by the server. It cannot be undone.',style:TextStyle(fontWeight:FontWeight.w600)),
        const SizedBox(height:12),
        if(_loading)...[const Text('Checking linked records.'),const SizedBox(height:8),const LinearProgressIndicator()],
        if(_error!=null)...[Text(_error!,style:TextStyle(color:Theme.of(context).colorScheme.error)),
          if(!_hasJob)TextButton.icon(onPressed:_busy?null:_loadPreview,icon:const Icon(Icons.refresh),label:const Text('Refresh preview'))],
        if(_preview!=null||_hasJob)...[
          const Text('Records included in this deletion:',style:TextStyle(fontWeight:FontWeight.bold)),const SizedBox(height:6),
          ...counts.entries.where((entry)=>entry.value is num&&(entry.value as num)>0).map((entry)=>Padding(padding:const EdgeInsets.symmetric(vertical:3),child:Row(children:[Expanded(child:Text(_countLabel(entry.key.toString()))),Text(entry.value.toString(),style:const TextStyle(fontWeight:FontWeight.w600))]))),
        ],
        if(_preview!=null)...[
          if(blockers.isNotEmpty)...[const Divider(),const Text('Deletion blocked',style:TextStyle(fontWeight:FontWeight.bold)),...blockers.map((reason)=>Padding(padding:const EdgeInsets.only(top:5),child:Text('• $reason')))],
          if(cleanupSteps.isNotEmpty)...[const Divider(),const Text('Required cleanup',style:TextStyle(fontWeight:FontWeight.bold)),...cleanupSteps.whereType<Map>().map((step)=>Padding(padding:const EdgeInsets.only(top:5),child:Text('${step['count']??''} ${step['description']??''}')))],
          if(!_canDelete)...[const SizedBox(height:8),const Text('Resolve the listed blockers using the approved account, file or data-management actions, then refresh this preview.'),TextButton.icon(onPressed:_loadPreview,icon:const Icon(Icons.refresh),label:const Text('Refresh preview'))],
          if(_canDelete)...[
            const Divider(),Text('Type ${widget.departmentCode} exactly, then enter your current Admin password twice to confirm.'),const SizedBox(height:12),
            TextField(controller:_code,enabled:!_busy,autocorrect:false,enableSuggestions:false,onChanged:(_)=>setState((){}),decoration:InputDecoration(labelText:'Department code',errorText:_code.text.isNotEmpty&&_code.text!=widget.departmentCode?'Department code does not match':null)),
            const SizedBox(height:8),TextField(controller:_password,enabled:!_busy,obscureText:true,autocorrect:false,enableSuggestions:false,onChanged:(_)=>setState((){}),decoration:const InputDecoration(labelText:'Admin password')),
            const SizedBox(height:8),TextField(controller:_again,enabled:!_busy,obscureText:true,autocorrect:false,enableSuggestions:false,onChanged:(_)=>setState((){}),decoration:InputDecoration(labelText:'Confirm password',errorText:_again.text.isNotEmpty&&_password.text!=_again.text?'Passwords do not match':null)),
          ],
        ],
        if(_hasJob)...[
          const Divider(),Text(_phaseLabel(_job?['phase']?.toString()??''),style:const TextStyle(fontWeight:FontWeight.bold)),
          const SizedBox(height:8),LinearProgressIndicator(value:progress),const SizedBox(height:6),
          if(total>0)Text('$completed of $total confirmed steps'),
          if((_job?['message']??'').toString().isNotEmpty)Text(_job!['message'].toString()),
          if(_needsRetry)const Text('Deletion is incomplete. Retry the same authorized job to resume safely.',style:TextStyle(fontWeight:FontWeight.w600)),
          const SizedBox(height:8),const Text('The job was authorized with your matching Admin passwords. Only the same signed-in Admin can continue it. EduTrack may remain temporarily paused until deletion finishes.'),
          if(!_autoContinue&&!_busy&&!_needsRetry)const Text('Select Continue deletion to resume this job.'),
        ],
        if(_busy)...[const SizedBox(height:12),Text(_hasJob?'Running the next confirmed step.':'Submitting the confirmed deletion.'),const LinearProgressIndicator()],
      ]))),
      actions:[TextButton(onPressed:_busy?null:(){_stopContinuation();Navigator.pop(context,false);},child:Text(_hasJob?'Pause and close':'Cancel')),
        if(_hasJob)FilledButton(onPressed:_busy||_loading||_autoContinue?null:_continueJob,child:Text(_needsRetry?'Retry deletion':'Continue deletion'))
        else FilledButton(style:FilledButton.styleFrom(backgroundColor:Colors.red),onPressed:_canDelete&&_matched&&!_busy?_delete:null,child:const Text('Permanently delete'))],
    ));
  }

}

// Ownership recovery never starts or advances a deletion. It is a separate,
// explicit and audited server action for an already-confirmed exact job.
class _DepartmentTakeoverDialog extends StatefulWidget {
  final Map<String,dynamic> pending;
  const _DepartmentTakeoverDialog({required this.pending});
  @override
  State<_DepartmentTakeoverDialog> createState()=>_DepartmentTakeoverDialogState();
}

class _DepartmentTakeoverDialogState extends State<_DepartmentTakeoverDialog> {
  final _code=TextEditingController(),_password=TextEditingController(),_again=TextEditingController();
  Map<String,dynamic>? _status;
  bool _loading=true,_busy=false,_unavailableConfirmed=false,_verifiedTransfer=false;
  String? _error;
  String get _departmentCode=>widget.pending['departmentCode'].toString();
  String get _departmentId=>widget.pending['departmentId'].toString();
  String get _jobId=>widget.pending['jobId'].toString();
  bool get _sameJob=>_status?['jobId']==_jobId&&_status?['departmentId']==_departmentId&&_status?['departmentCode']==_departmentCode;
  bool get _canTakeover=>_error==null&&_sameJob&&_status?['inProgress']==true&&_status?['canTakeover']==true;
  bool get _owned=>_sameJob&&_status?['inProgress']==true&&_status?['canTakeover']!=true&&_status?['maintenance']!=true;
  bool get _matched=>_unavailableConfirmed&&_code.text==_departmentCode&&_password.text.isNotEmpty&&_password.text==_again.text;

  @override
  void initState(){super.initState();_refresh();}
  @override
  void dispose(){_code.clear();_password.clear();_again.clear();_code.dispose();_password.dispose();_again.dispose();super.dispose();}
  void _clear(){_code.clear();_password.clear();_again.clear();_unavailableConfirmed=false;}
  String _detail(Object e)=>e is EduTrackRequestException?e.message:e.toString();
  Future<void> _refresh() async {
    if(_busy)return;
    setState((){_loading=true;_status=null;_error=null;_verifiedTransfer=false;_clear();});
    try{
      final status=await EduTrackApi.instance.request('admin.departments.deleteStatus');
      if(!mounted)return;
      if(status['inProgress']==true && (status['jobId']!=_jobId||status['departmentId']!=_departmentId||status['departmentCode']!=_departmentCode)){
        throw const FormatException('The pending job or department changed. Close this dialog and check the new status.');
      }
      if(status['inProgress'] is! bool)throw const FormatException('The pending job status could not be verified.');
      setState((){_status=status;_loading=false;});
    }catch(e){if(mounted)setState((){_error=_detail(e);_loading=false;});}
  }

  Future<void> _takeover() async {
    if(!_canTakeover||!_matched||_loading||_busy)return;
    final payload=<String,dynamic>{'departmentId':_departmentId,'departmentCode':_code.text,'jobId':_jobId,'confirmTakeover':true,
      'confirmPassword':_password.text,'confirmPasswordAgain':_again.text};
    setState((){_busy=true;_error=null;_clear();});
    try{
      final result=await EduTrackApi.instance.request('admin.departments.deleteTakeover',payload:payload);
      if(!mounted)return;
      if(result['jobId']!=_jobId||result['departmentId']!=_departmentId||result['departmentCode']!=_departmentCode||result['deleted']!=false||result['inProgress']!=true){
        throw const FormatException('Ownership recovery response could not be verified.');
      }
      if(result['canTakeover']==false&&result['ownerStatus']=='active-session'){
        setState((){_status=result;_busy=false;_verifiedTransfer=true;});
      }else if(result['canTakeover']==true&&result['needsRetry']==true){
        setState((){_status=result;_busy=false;_error='Ownership was not changed. ${result['message']??'Wait for the active worker, then refresh status.'}';});
      }else{throw const FormatException('Ownership could not be verified. Refresh the current status.');}
    }catch(e){
      if(mounted)setState((){_busy=false;_status=null;_error='Ownership recovery not confirmed: ${_detail(e)}. Refresh status before retrying.';});
    }finally{payload.remove('confirmPassword');payload.remove('confirmPasswordAgain');}
  }

  String _ownerLabel(dynamic value){
    switch(value){case 'active':return 'Original Admin account is active';case 'unavailable':return 'Original Admin account is unavailable';case 'active-session':return 'Your active Admin session';default:return 'Original Admin availability is unknown';}
  }
  @override
  Widget build(BuildContext context){
    final counts=_status?['counts'];
    return PopScope(canPop:!_busy,child:AlertDialog(
      title:Text('Review deletion ownership: $_departmentCode'),
      content:SizedBox(width:420,child:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,crossAxisAlignment:CrossAxisAlignment.start,children:[
        const Text('Another Admin already authorized a permanent department deletion. Take ownership only if that administrator cannot resume. This transfers responsibility for the same confirmed job and is audited; it does not start the deletion.',style:TextStyle(fontWeight:FontWeight.w600)),
        const SizedBox(height:12),
        if(_loading)...[const Text('Checking current job ownership.'),const LinearProgressIndicator()],
        if(_error!=null)...[Text(_error!,style:TextStyle(color:Theme.of(context).colorScheme.error)),const SizedBox(height:8)],
        if(_status!=null&&_sameJob)...[
          Text('Department: $_departmentCode'),Text('Job: $_jobId'),Text('Owner status: ${_ownerLabel(_status!['ownerStatus'])}'),
          Text('Current phase: ${_status!['phase']??'Unknown'}'),
          if(_status!['totalCount'] is num)Text('${_status!['completedCount']??0} of ${_status!['totalCount']} confirmed steps'),
          if(counts is Map)...[const SizedBox(height:8),const Text('Original approved records:',style:TextStyle(fontWeight:FontWeight.bold)),
            ...counts.entries.where((entry)=>entry.value is num&&(entry.value as num)>0).map((entry)=>Text('${entry.key.toString().replaceAll('_',' ')}: ${entry.value}'))],
          if(_verifiedTransfer)...[const Divider(),const Text('Ownership recovered and recorded in the Admin audit log. Return to the pending job to continue when ready.',style:TextStyle(fontWeight:FontWeight.bold))],
          if(_owned&&!_verifiedTransfer)const Text('This job is already assigned to your active Admin account. No new ownership change is required.'),
        ],
        if(_status?['inProgress']==false)const Text('This job is no longer in progress. Close and check deletion status.'),
        if(_canTakeover)...[
          const Divider(),
          CheckboxListTile(contentPadding:EdgeInsets.zero,title:const Text('I confirm the original Admin cannot resume this job.'),value:_unavailableConfirmed,onChanged:_busy?null:(value)=>setState(()=>_unavailableConfirmed=value??false)),
          Text('Type $_departmentCode exactly and enter your current Admin password twice.'),const SizedBox(height:8),
          TextField(controller:_code,enabled:!_busy,autocorrect:false,enableSuggestions:false,onChanged:(_)=>setState((){}),decoration:InputDecoration(labelText:'Department code',errorText:_code.text.isNotEmpty&&_code.text!=_departmentCode?'Department code does not match':null)),
          const SizedBox(height:8),TextField(controller:_password,enabled:!_busy,obscureText:true,autocorrect:false,enableSuggestions:false,onChanged:(_)=>setState((){}),decoration:const InputDecoration(labelText:'Admin password')),
          const SizedBox(height:8),TextField(controller:_again,enabled:!_busy,obscureText:true,autocorrect:false,enableSuggestions:false,onChanged:(_)=>setState((){}),decoration:InputDecoration(labelText:'Confirm password',errorText:_again.text.isNotEmpty&&_again.text!=_password.text?'Passwords do not match':null)),
        ],
        if(_busy)...[const SizedBox(height:12),const Text('Verifying ownership transfer.'),const LinearProgressIndicator()],
      ]))),
      actions:[TextButton(onPressed:_busy?null:()=>Navigator.pop(context,_status),child:const Text('Close')),
        if(_owned)FilledButton(onPressed:()=>Navigator.pop(context,_status),child:const Text('Return to pending job'))
        else ...[TextButton(onPressed:_busy||_loading?null:_refresh,child:const Text('Refresh status')),
          FilledButton(onPressed:_canTakeover&&_matched&&!_busy&&!_loading?_takeover:null,child:const Text('Take over confirmed job'))],
      ],
    ));
  }
}

class _AdminWorkspaceScreenState extends State<AdminWorkspaceScreen> {
  bool _exitDialogOpen = false;
  int _tab = 0;
  String _page = 'Home';
  String _password = '';
  String? _department, _section, _batch, _classId;
  Timer? _credentialTimer;

  final Set<String> _selectedStudents = {};
  final Set<String> _selectedStaff = {};
  final Set<String> _selectedHods = {};
  final Set<String> _selectedEvents = {};
  final Set<String> _selectedNotices = {};
  bool _publishingNotice=false;
  String _noticeLabel="";
  double? _noticeProgress;
  final Map<String, _TemporaryCredential> _studentCredentials = {};

  final List<String> _departments = [];
  final Map<String, List<String>> _batches = {};
  final Map<String,List<Map<String,dynamic>>> _batchRows = {};
  Set<String>? _rosterIds;
  final Map<String,List<Map<String,dynamic>>> _classRows = {};
  bool _loadingClasses = false, _savingClass = false;
  String? _classError;
  bool _loadingBatches = false, _loadingRoster = false, _savingBatch = false;
  String? _batchError, _rosterError;
  final Map<String, String> _departmentIds = {};
  final Map<String,Map<String,dynamic>> _departmentRows = {};
  final Map<String, String> _departmentAliases = {};
  final Map<String, Map<String, dynamic>> _studentRows = {};
  final Map<String, Map<String, dynamic>> _staffRows = {};
  bool _directoryReady = false, _directoryLoading = false, _savingDirectory = false;
  bool _departmentDeletionMaintenance=false, _checkingDeletionStatus=false;
  Map<String,dynamic>? _pendingDepartmentDeletion;
  void _recordDeletionStatus(Map<String,dynamic>? status){
    if(mounted)setState((){_pendingDepartmentDeletion=status;_departmentDeletionMaintenance=status!=null;});
  }
  Future<void> _checkDeletionStatus({bool refreshDirectory=false}) async {
    if(_checkingDeletionStatus||!mounted)return;
    setState(()=>_checkingDeletionStatus=true);
    try{
      final status=await EduTrackApi.instance.request('admin.departments.deleteStatus');
      if(!mounted)return;
      if(status['inProgress']==true){
        if(status['departmentId'] is! String||status['departmentCode'] is! String||status['jobId'] is! String||status['counts'] is! Map){
          throw const FormatException('Pending department status was incomplete.');
        }
        _recordDeletionStatus(status);
      }else if(status['inProgress']==false){
        _recordDeletionStatus(null);
        if(status['maintenance']==true){setState(()=>_departmentDeletionMaintenance=true);}
        else if(refreshDirectory){await _loadDirectory();}
      }else{throw const FormatException('Department deletion status could not be verified.');}
    }catch(error){
      if(mounted){setState(()=>_departmentDeletionMaintenance=true);_message('Unable to check pending deletion: ${error is EduTrackRequestException?error.message:error}');}
    }finally{if(mounted)setState(()=>_checkingDeletionStatus=false);}
  }

  final List<AdminStudent> _students = [];
  final List<AdminStaff> _staff = [];
  final List<_AdminNotice> _notices = _sharedAdminNotices;
  final List<_AdminEvent> _events = [];
  final Map<String, String> _hods = _sharedAdminHods;

  @override
  void initState() {
    super.initState();
    _password = widget.initialPassword;
    for (final d in _departments) {
      _hods.putIfAbsent(d, () => '');
      _batches.putIfAbsent(d, () => []);
    }
    _loadDirectory();
    _credentialTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && _studentCredentials.isNotEmpty) setState(() {});
    });
  }

  @override
  void dispose() {
    _credentialTimer?.cancel();
    super.dispose();
  }

  void _message(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }
  String _val(Map<String, dynamic> row, String key) => row[key]?.toString() ?? '';
  String _batchLabel(dynamic input) {
    final year = int.tryParse(input.toString());
    return year == null ? '' : '$year-${year + 4}';
  }
  int _batchYear(String input) {
    final year = int.tryParse(input.split('-').first.trim());
    if (year == null || year < 1900 || year > 2199) throw Exception('Select a valid admission batch.');
    return year;
  }
  String _departmentId(String department) {
    final id = _departmentIds[department];
    if (id == null) throw Exception('Select an existing department.');
    return id;
  }
  Future<bool>? _directoryLoad;
  Future<bool> _loadDirectory() => _directoryLoad ??= _performDirectoryLoad();
  Future<bool> _performDirectoryLoad() async {
    _directoryLoading = true;
    try {
      final api = EduTrackApi.instance;
      final response = await Future.wait([
        api.request('admin.departments.list'), api.request('admin.students.list'), api.request('admin.staff.list'),
      ]);
      final departments = (response[0]['departments'] as List).map((x) => Map<String,dynamic>.from(x as Map)).toList();
      final students = (response[1]['students'] as List).map((x) => Map<String,dynamic>.from(x as Map)).toList();
      final staff = (response[2]['staff'] as List).map((x) => Map<String,dynamic>.from(x as Map)).toList();
      if (!mounted) return false;
      final codes = {for (final d in departments) _val(d, r'$id'): _val(d,'department_code')};
      final staffNames = {for (final m in staff) _val(m,r'$id'): _val(m,'full_name')};
      setState(() {
        _departmentIds.clear(); _departmentRows.clear(); _departmentAliases.clear(); _departments.clear(); _batches.clear(); _hods.clear();
        for (final d in departments) {
          final code = _val(d,'department_code');
          if (code.isEmpty || d['is_active']==false) continue;
          _departmentRows[code]=d;
          _departments.add(code); _departmentIds[code] = _val(d,r'$id');
          _departmentAliases[code.toLowerCase()] = code;
          _departmentAliases[_val(d,'department_name').trim().toLowerCase()] = code;
          _batches[code] = (_batchRows[code] ?? []).map((b) => _batchLabel(b["admissionBatch"])).toList();
          _hods[code] = staffNames[_val(d,'hod_staff_id')] ?? '';
        }
        _students.clear(); _studentRows.clear();
        for (final row in students) {
          final department = codes[_val(row,'department_id')] ?? '';
          final batch = _batchLabel(row['admission_batch']);
          final roll = _val(row,'roll_number'); _studentRows[roll] = row;
          _students.add(AdminStudent(name:_val(row,'full_name'), roll:roll, email:_val(row,'email'), phone:_val(row,'phone'), parentPhone:_val(row,'parent_phone'), department:department, batch:batch));
          if (department.isNotEmpty && batch.isNotEmpty) {
            final batches = _batches.putIfAbsent(department, () => []);
            if (!batches.contains(batch)) batches.add(batch);
          }
        }
        for (final batches in _batches.values) { batches.sort((a,b) => b.compareTo(a)); }
        _staff.clear(); _staffRows.clear();
        for (final row in staff) {
          final id = _val(row,'employee_id'); _staffRows[id] = row;
          _staff.add(AdminStaff(name:_val(row,'full_name'), staffId:id, email:_val(row,'email'), phone:_val(row,'phone'), department:codes[_val(row,'department_id')] ?? ''));
        }
        _directoryReady = true;
        if (_department != null && !_departments.contains(_department)) { _department = null; _section = null; _batch = null; _classId = null; }
        if (_batch != null && !(_batches[_department] ?? []).contains(_batch)) _batch = null;
        _clearSelections();
      });
      return true;
    } catch (error) {
      if (mounted) {
        setState(() => _directoryReady = false);
        if(error is EduTrackRequestException&&error.code=='DEPARTMENT_MAINTENANCE'){
          setState(()=>_departmentDeletionMaintenance=true);
          await _checkDeletionStatus();
        }else{_message('Could not load database records: $error');}
      }
      return false;
    } finally { _directoryLoading = false; _directoryLoad = null; }
  }
  Future<bool> _readyDirectory() async {
    if (_directoryReady) return true;
    return _loadDirectory();
  }
  Future<void> _saveDirectory(Future<void> Function() save, String success,{String Function()? successMessage,String failurePrefix='Database save not completed',Future<void> Function(String)? onFailure}) async {
    if (_savingDirectory) { _message('A database save is already in progress.'); return; }
    _savingDirectory = true;
    try {
      if (!await _readyDirectory()) return;
      final capability = await EduTrackApi.instance.request('admin.registration.capabilities');
      if (capability['version'] != 'academic-registration-v1') throw Exception('Registration service is unavailable.');
      await save();
      final refreshed = await _loadDirectory();
      if (mounted && _department != null) {
        await _loadBatches(_department!);
        if (_batch != null) {await _loadClasses(_department!,_batch!);await _loadRoster(_department!, _batch!);}
      }
      final message=successMessage?.call()??success;
      _message(refreshed ? message : message+' Could not refresh; reopen Admin to sync.');
    } catch (error) {
      final detail=error is EduTrackRequestException?error.message:error.toString();
      if(onFailure!=null && mounted){await onFailure(detail);}
      else{_message('$failurePrefix: $detail');}
    }
    finally { _savingDirectory = false; }
  }

  void _go(String page) {
    if (page == 'Departments' && !_directoryLoading) _loadDirectory();
    if (page == 'Notices') _loadAdminNotices();
    if (page == 'Notifications') _loadSecurityEvents();
    setState(() {
      _page = page;
      _department = null;
      _section = null;
      _batch = null;
      _classId = null;
      _tab = page == 'Home' ? 0 : page == 'Notifications' ? 1 : page == 'Settings' ? 2 : 0;
      _clearSelections();
    });
  }
  void _clearSelections() {
    _selectedStudents.clear(); _selectedStaff.clear(); _selectedHods.clear();
    _selectedEvents.clear(); _selectedNotices.clear();
  }
  // Every non-home tab is a back destination, even when its hierarchy is empty.
  bool get _isNested => _page != 'Home' || _department != null || _section != null || _batch != null || _classId != null;
  void _goBack() {
    setState(() {
      if(_classId!=null){_classId=null;_rosterIds=null;}
      else if (_batch != null) { _batch = null; _section = null; _rosterIds = null; }
      else if (_section != null) { _section = null; }
      else if (_department != null) { _department = null; }
      else { _page = 'Home'; _tab = 0; }
      _clearSelections();
    });
  }

  Future<void> _handleSystemBack() async {
    if (!mounted) return;
    if (_isNested) { _goBack(); return; }
    if (_exitDialogOpen) return;
    _exitDialogOpen = true;
    try {
      final shouldExit = await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Exit EduTrack?'),
          content: const Text('Do you want to close the app? You will remain signed in if you cancel.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('Exit')),
          ],
        ),
      );
      if (shouldExit == true && mounted) await SystemNavigator.pop();
    } finally {
      _exitDialogOpen = false;
    }
  }

  Future<bool> _confirmPassword(String action,{String? warning,String? failureMessage}) async {
    final c = TextEditingController();
    final confirmation = TextEditingController();
    final needsConfirmation = action.startsWith('delete ') || action.startsWith('remove ');
    String? validation;
    final route = DialogRoute<bool>(context: context, builder: (ctx) => StatefulBuilder(builder:(ctx,setDialog)=>AlertDialog(
      title: Text('Confirm $action'),
      content: SingleChildScrollView(child:Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        if(warning!=null)...[Text(warning),const SizedBox(height:12)],
        Text('Enter the current Admin password to $action.'), const SizedBox(height: 12),
        TextField(controller: c, obscureText: true, autofocus: true, enableSuggestions:false, autocorrect:false, decoration: const InputDecoration(labelText: 'Admin password')),
        if(needsConfirmation)...[
          const SizedBox(height:12),
          TextField(controller:confirmation,obscureText:true,enableSuggestions:false,autocorrect:false,decoration:const InputDecoration(labelText:'Confirm password')),
        ],
        if(validation!=null) Padding(padding:const EdgeInsets.only(top:8),child:Text(validation!,style:TextStyle(color:Theme.of(ctx).colorScheme.error))),
      ])),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () {
          if(c.text.isEmpty){setDialog(()=>validation='Enter the current Admin password.');return;}
          if(needsConfirmation && c.text!=confirmation.text){setDialog(()=>validation='Passwords do not match.');return;}
          Navigator.pop(ctx, widget.initialPassword.isEmpty || c.text == _password);
        }, child: const Text('Confirm'))],
    )));
    final ok = await Navigator.of(context).push(route);
    await route.completed;
    if(ok==true&&widget.initialPassword.isEmpty)_password=c.text; // freshly entered, memory only; server re-verifies on mutation
    c.clear();c.dispose();confirmation.clear();confirmation.dispose();
    if (ok == false) _message(failureMessage??'Incorrect password. Nothing was deleted.');
    return ok == true;
  }

  Future<Map<String,dynamic>> _issueTemporary(String role,String loginId) async {
    final row = role == 'student' ? _studentRows[loginId] : _staffRows[loginId];
    if (row == null) throw Exception('Account is not registered.');
    return EduTrackApi.instance.request('admin.accounts.generateTempPassword',payload:{'role':role,'id':row[r'$id']});
  }

  Future<void> _generateStudentTemporaryPassword(AdminStudent student) async {
    Map<String,dynamic> issued;
    try { issued=await _issueTemporary('student',student.roll); } catch(e) { _message('Temporary password not issued: $e'); return; }
    if(!mounted) return;
    final password=issued['temporaryPassword'].toString();
    final expiry=DateTime.parse(issued['expiresAt'].toString()).toLocal();
    setState(() => _studentCredentials[student.roll] = _TemporaryCredential(password, expiry));
    await showDialog<void>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Temporary Student Password'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(student.name, style: const TextStyle(fontWeight: FontWeight.bold)),
        Text('Student ID: ${student.roll}'), const SizedBox(height: 12),
        SelectableText(password, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold, color: adminBlue, letterSpacing: 1)),
        const SizedBox(height: 10),
        const Text('Valid for 5 minutes from generation. The student must set a new password after logging in.', style: TextStyle(fontSize: 12)),
        const SizedBox(height: 8),
        const Text('This password is issued by the secure backend and can be used once.', style: TextStyle(fontSize: 11, color: Colors.redAccent)),
      ]),
      actions: [TextButton(onPressed: () { Clipboard.setData(ClipboardData(text: password)); Navigator.pop(ctx); _message('Temporary password copied.'); }, child: const Text('Copy & Close')),
        FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Done'))],
    ));
  }

  Widget _credentialInfo(String roll) {
    final credential = _studentCredentials[roll];
    if (credential == null) return const SizedBox.shrink();
    if (credential.expired) {
      return const Padding(
        padding: EdgeInsets.only(bottom: 6),
        child: Text('Temporary password expired', style: TextStyle(color: Colors.red, fontSize: 11)),
      );
    }
    final seconds = credential.remaining.inSeconds;
    final time = '${(seconds ~/ 60).toString().padLeft(2, '0')}:${(seconds % 60).toString().padLeft(2, '0')}';
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: const Color(0xFFFFF5E8), borderRadius: BorderRadius.circular(10)),
        child: Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('5-minute temporary password', style: TextStyle(fontSize: 10, color: Colors.deepOrange, fontWeight: FontWeight.w700)),
            SelectableText(credential.password, style: const TextStyle(fontSize: 14, color: adminText, fontWeight: FontWeight.bold, letterSpacing: 1)),
            Text('Expires in $time', style: const TextStyle(fontSize: 10, color: Colors.deepOrange)),
          ])),
          IconButton(tooltip: 'Copy temporary password', onPressed: () { Clipboard.setData(ClipboardData(text: credential.password)); _message('Temporary password copied.'); }, icon: const Icon(Icons.copy, color: adminBlue)),
        ]),
      ),
    );
  }

  // Departments and admission batches
  Future<void> _addDepartment() async {
    final c = TextEditingController();
    final value = await showDialog<String>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Add Department'), content: TextField(controller: c, autofocus: true, textCapitalization: TextCapitalization.words,
        decoration: const InputDecoration(labelText: 'Department name', hintText: 'Example: Mechanical')),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () { if (c.text.trim().isNotEmpty) Navigator.pop(ctx, c.text.trim()); }, child: const Text('Add'))],
    ));
    c.dispose();
    if (value == null || !mounted) return;
    if (_departments.any((d) => d.toLowerCase() == value.toLowerCase())) { _message('This department already exists.'); return; }
    final code = value.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]+'), '-').replaceAll(RegExp(r'^-+|-+$'), '');
    if (code.isEmpty || code.length > 20) { _message('Enter a department name or code up to 20 characters.'); return; }
    await _saveDirectory(() async {
      await EduTrackApi.instance.request('admin.departments.save', payload: {'departmentName': value, 'departmentCode': code, 'isActive': true});
    }, '$value department added.');
  }

  Future<void> _editDepartment(String department) async {
    final row=_departmentRows[department];
    if(row==null)return;
    final name=TextEditingController(text:_val(row,'department_name'));
    final code=TextEditingController(text:_val(row,'department_code'));
    final route=DialogRoute<Map<String,dynamic>>(context:context,builder:(ctx)=>AlertDialog(
      title:const Text('Edit Department'),
      content:Column(mainAxisSize:MainAxisSize.min,children:[
        TextField(controller:name,decoration:const InputDecoration(labelText:'Department name')),
        TextField(controller:code,decoration:const InputDecoration(labelText:'Department code')),
      ]),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
        FilledButton(onPressed:(){if(name.text.trim().isNotEmpty && code.text.trim().isNotEmpty)Navigator.pop(ctx,{
          'id':row[r'$id'],'departmentName':name.text.trim(),'departmentCode':code.text.trim().toUpperCase(),
          'description':row['description']??'','isActive':true,
        });},child:const Text('Save Department'))],
    ));
    final input=await Navigator.of(context).push(route);await route.completed;name.dispose();code.dispose();
    if(input==null || !mounted)return;
    if(!await _confirmPassword('edit department',failureMessage:'Incorrect password. No department changes were saved.')||!mounted)return;
    await _saveDirectory(()async{await EduTrackApi.instance.request('admin.departments.save',payload:{...input,'confirmPassword':_password});},'Department updated.');
  }

  Future<void> _removeDepartment(String department) async {
    final row=_departmentRows[department];
    if(row==null)return;
    await _openDepartmentDeleteDialog(_val(row,r'$id'),_val(row,'department_code'));
  }
  Future<void> _openDepartmentTakeoverDialog() async {
    final pending=_pendingDepartmentDeletion;
    if(_savingDirectory||pending==null||pending['canTakeover']!=true)return;
    setState(()=>_savingDirectory=true);
    try{
      final status=await showDialog<Map<String,dynamic>>(context:context,barrierDismissible:false,builder:(_)=>_DepartmentTakeoverDialog(pending:Map<String,dynamic>.of(pending)));
      if(!mounted)return;
      if(status!=null&&status['inProgress']==true){_recordDeletionStatus(status);}
      else{await _checkDeletionStatus(refreshDirectory:true);}
    }finally{if(mounted)setState(()=>_savingDirectory=false);else{_savingDirectory=false;}}
  }
  Future<void> _openDepartmentDeleteDialog(String departmentId,String departmentCode) async {
    if(_savingDirectory||departmentId.isEmpty||departmentCode.isEmpty)return;
    if(_pendingDepartmentDeletion?['canTakeover']==true){_message('Review the ownership recovery option before resuming another Admin’s job.');return;}
    _savingDirectory=true;
    try {
      final deleted=await showDialog<bool>(context:context,barrierDismissible:false,builder:(_)=>_DepartmentDeleteDialog(
        departmentId:departmentId,departmentCode:departmentCode,onJobStatus:_recordDeletionStatus));
      if(deleted!=true||!mounted)return;
      _recordDeletionStatus(null);
      final refreshed=await _loadDirectory();
      if(!mounted)return;
      _message(refreshed?'Department $departmentCode deleted.':'Department $departmentCode deleted. Reopen Admin to refresh.');
    }finally{if(mounted)setState(()=>_savingDirectory=false);else{_savingDirectory=false;}}
  }

  Map<String,dynamic>? _batchRow(String department, String batch) {
    for (final row in _batchRows[department] ?? <Map<String,dynamic>>[]) {
      if (_batchLabel(row['admissionBatch']) == batch) return row;
    }
    return null;
  }

  Future<bool> _loadBatches(String department) async {
    if (!mounted) return false;
    setState(() { _loadingBatches = true; _batchError = null; });
    try {
      final response = await EduTrackApi.instance.request('admin.batches.list', payload:{'departmentId':_departmentId(department)});
      final rows = _mappedRows(response['batches']);
      if (!mounted) return false;
      setState(() {
        _batchRows[department] = rows;
        _batches[department] = rows.map((r)=>_batchLabel(r['admissionBatch'])).toList();
      });
      return true;
    } catch(e) {
      if (mounted) setState(() => _batchError = 'Could not load batches: $e');
      return false;
    } finally {if(mounted)setState(()=>_loadingBatches=false);}
  }

  Map<String,dynamic>? _selectedClassRow() {
    if(_department==null || _batch==null || _classId==null)return null;
    final parent=_batchRow(_department!,_batch!);
    for(final row in _classRows[parent?['id']]??<Map<String,dynamic>>[]){
      if(row['id']==_classId)return row;
    }
    return null;
  }

  Future<bool> _loadClasses(String department,String batch) async {
    final id=_batchRow(department,batch)?['id'];
    if(id==null)return false;
    setState((){_loadingClasses=true;_classError=null;});
    try{
      final result=await EduTrackApi.instance.request('admin.batchClasses.list',payload:{'batchId':id});
      if(!mounted)return false;
      setState(()=>_classRows[id.toString()]=_mappedRows(result['classes']));
      return true;
    }catch(e){if(mounted)setState(()=>_classError='Could not load classes: $e');return false;}
    finally{if(mounted)setState(()=>_loadingClasses=false);}
  }

  Future<void> _loadRoster(String department,String batch) async {
    final info=_batchRow(department,batch);
    final classId=_classId;
    if(info?['id']==null || classId==null)return;
    setState((){_loadingRoster=true;_rosterIds=null;_rosterError=null;});
    try{
      final response=await EduTrackApi.instance.request('admin.batchClasses.students',payload:{'batchId':info!['id'],'classId':classId});
      if(!mounted || _department!=department || _batch!=batch || _classId!=classId)return;
      setState(()=>_rosterIds=_mappedRows(response['students']).map((r)=>_val(r,r'$id')).toSet());
    }catch(e){if(mounted && _department==department && _batch==batch && _classId==classId)setState(()=>_rosterError='Could not load students: $e');}
    finally{if(mounted)setState(()=>_loadingRoster=false);}
  }

  Future<void> _openBatch(String department,String batch) async {
    final row=_batchRow(department,batch);
    if(row==null || !mounted)return;
    setState((){_section='Classes';_batch=batch;_classId=null;_classError=null;_selectedStudents.clear();});
    if(row['id']!=null)await _loadClasses(department,batch);
  }

  Future<void> _openClass(Map<String,dynamic> row) async {
    if(_department==null || _batch==null || row['id']==null)return;
    setState((){_classId=row['id'].toString();_selectedStudents.clear();});
    await _loadRoster(_department!,_batch!);
  }

  Future<String?> _chooseBatch(String department,{Map<String,dynamic>? row}) async {
    final registered=row?['id']!=null;
    final editing=row!=null;
    final startValue=(row?['startYear']??row?['admissionBatch']??DateTime.now().year).toString();
    final endValue=(row?['endYear']??((int.tryParse(startValue)??DateTime.now().year)+4)).toString();
    final startYear=TextEditingController(text:startValue),endYear=TextEditingController(text:endValue);
    final route=DialogRoute<Map<String,dynamic>>(context:context,builder:(ctx)=>AlertDialog(
      title:Text(editing?'Edit Academic Batch':'Create Academic Batch'),
      content:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,children:[
        Align(alignment:Alignment.centerLeft,child:Text('Department: $department')),
        TextField(controller:startYear,readOnly:row!=null,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'Academic Start Year')),
        TextField(controller:endYear,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'Academic End Year')),
      ])),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
        FilledButton(onPressed:(){
          final first=int.tryParse(startYear.text.trim()),last=int.tryParse(endYear.text.trim());
          if(first==null || last==null || first<1900 || last>2199 || last<=first){_message('Enter valid academic start and end years.');return;}
          Navigator.pop(ctx,{'departmentId':_departmentId(department),'startYear':first,'endYear':last,if(registered)'id':row!['id']});
        },child:Text(editing?'Save Batch':'Create Batch'))],
    ));
    final result=await Navigator.of(context).push(route);await route.completed;
    startYear.dispose();endYear.dispose();
    if(result==null || !mounted || _savingBatch)return null;
    if(registered && (!await _confirmPassword('edit batch',failureMessage:'Incorrect password. No batch changes were saved.')||!mounted))return null;
    _savingBatch=true;
    try{
      final response=await EduTrackApi.instance.request('admin.batches.save',payload:{...result,if(registered)'confirmPassword':_password});
      final returned=response['batch'];
      await _loadBatches(department);
      if(returned is Map && returned['id']!=null && mounted){
        final batch=Map<String,dynamic>.from(returned);
        final key=_batchLabel(batch['admissionBatch']??result['startYear']);
        // Prefer the canonical returned row over an eventually-consistent
        // department list still reporting the inferred admission cohort.
        if(_batchRow(department,key)?['id']!=batch['id'] ||
            _batchRow(department,key)?['label']!=batch['label']){
          setState((){
            final rows=_batchRows.putIfAbsent(department,()=>[]);
            rows.removeWhere((r)=>_batchLabel(r['admissionBatch'])==key);
            rows.add(batch);
            final labels=_batches.putIfAbsent(department,()=>[]);
            if(!labels.contains(key))labels.add(key);
          });
        }
      }
      if(_batch!=null && _department==department)await _loadClasses(department,_batch!);
      _message(editing?'Batch updated.':'Batch created.');
      return _batchLabel(result['startYear']);
    }catch(e){_message('Batch save not completed: $e');return null;}
    finally{_savingBatch=false;}
  }

  Future<void> _editClass({Map<String,dynamic>? row}) async {
    if(_department==null || _batch==null || _savingClass || _savingBatch)return;
    final department=_department!,batchKey=_batch!;
    final cohort=_batchRow(department,batchKey);
    if(cohort==null)return;
    var batchId=cohort['id']?.toString();
    final legacy=batchId==null;
    if(legacy && row!=null)return;
    final start=_batchYear(batchKey);
    final name=TextEditingController(text:row?['className']?.toString()??'');
    final startYear=TextEditingController(text:start.toString());
    final endYear=TextEditingController(text:(start+4).toString());
    final route=DialogRoute<Map<String,dynamic>>(context:context,builder:(ctx)=>AlertDialog(
      title:Text(row==null?'Add Class':'Edit Class'),
      content:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,children:[
        TextField(controller:name,decoration:const InputDecoration(labelText:'Class Name',hintText:'Example: CSE A')),
        if(legacy)...[
          TextField(controller:startYear,readOnly:true,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'Academic Start Year')),
          TextField(controller:endYear,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'Academic End Year')),
        ],
      ])),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
        FilledButton(onPressed:(){
          if(name.text.trim().isEmpty)return;
          final end=int.tryParse(endYear.text.trim());
          if(legacy && (end==null || end<=start || end>2199)){
            _message('Enter a valid academic end year.');return;
          }
          Navigator.pop(ctx,{'className':name.text.trim(),if(legacy)'endYear':end});
        },child:Text(row==null?'Add Class':'Save Class'))],
    ));
    final value=await Navigator.of(context).push(route);await route.completed;
    name.dispose();startYear.dispose();endYear.dispose();
    if(value==null || !mounted)return;
    if(row!=null && (!await _confirmPassword('edit class',failureMessage:'Incorrect password. No class changes were saved.')||!mounted))return;
    if(_department!=department || _batch!=batchKey || _savingClass || _savingBatch)return;
    setState(()=>_savingClass=true);
    bool registeredNow=false;
    try{
      if(legacy){
        final response=await EduTrackApi.instance.request('admin.batches.save',payload:{
          'departmentId':_departmentId(department),'startYear':start,'endYear':value['endYear'],
        });
        final returned=response['batch'];
        await _loadBatches(department);
        if(returned is Map && returned['id']!=null && mounted){
          final canonical=Map<String,dynamic>.from(returned);
          // The returned persisted ID is authoritative even when the list
          // response still reflects the earlier inferred cohort.
          batchId=canonical['id'].toString();
          setState((){
            final rows=_batchRows.putIfAbsent(department,()=>[]);
            rows.removeWhere((r)=>_batchLabel(r['admissionBatch'])==batchKey);
            rows.add(canonical);
            final labels=_batches.putIfAbsent(department,()=>[]);
            if(!labels.contains(batchKey))labels.add(batchKey);
          });
          registeredNow=true;
        }else{
          throw Exception('Batch setup response did not contain its registered ID. Refresh this batch before retrying.');
        }
      }

      await EduTrackApi.instance.request('admin.batchClasses.save',payload:{
        'batchId':batchId,'className':value['className'],if(row!=null)'id':row['id'],if(row!=null)'confirmPassword':_password,
      });
      if(mounted && _department==department && _batch==batchKey)await _loadClasses(department,batchKey);
      _message(row==null?'Class created.':'Class updated.');
    }catch(e){
      if(legacy && mounted){
        if(!registeredNow)await _loadBatches(department);
        if(_department==department && _batch==batchKey)await _loadClasses(department,batchKey);
      }
      _message(registeredNow?'Batch saved, but class creation was not completed. Retry Add Class. $e':'Class save not completed: $e');
    }
    finally{if(mounted)setState(()=>_savingClass=false);}
  }

  Future<void> _removeClass(Map<String,dynamic> row) async {
    if(_department==null || _batch==null || _savingClass)return;
    final batchId=_batchRow(_department!,_batch!)?['id'];
    if(batchId==null)return;
    final approved=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
      title:const Text('Remove unused class?'),
      content:Text('Remove '+_val(row,'className')+'? Classes with linked students, subjects or academic records cannot be removed.'),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),
        FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('Remove'))],
    ));
    if(approved!=true || !mounted)return;
    if(!await _confirmPassword('delete class')||!mounted)return;
    _savingClass=true;
    try{
      await EduTrackApi.instance.request('admin.batchClasses.remove',payload:{'batchId':batchId,'classId':row['id'],'confirm':true,'confirmPassword':_password});
      if(_department!=null && _batch!=null)await _loadClasses(_department!,_batch!);
      _message('Unused class removed.');
    }catch(e){_message('Class removal not completed: $e');}
    finally{_savingClass=false;}
  }

  Future<void> _removeBatch(String department,Map<String,dynamic> row) async {
    final id=row['id'];
    if(id==null){
      await showDialog<void>(context:context,builder:(ctx)=>AlertDialog(
        title:const Text('Cannot delete batch'),
        content:const Text('This inferred batch contains existing student records. Linked students must remain intact. No batch or student records were deleted.'),
        actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('OK'))],
      ));
      return;
    }
    if(_savingBatch)return;
    final confirmed=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
      title:const Text('Delete unused batch?'),
      content:Text('Delete '+_val(row,'label')+'? Batches with classes, students or academic records cannot be deleted.'),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),
        FilledButton(style:FilledButton.styleFrom(backgroundColor:Colors.red),onPressed:()=>Navigator.pop(ctx,true),child:const Text('Delete Batch'))],
    ));
    if(confirmed!=true || !mounted)return;
    if(!await _confirmPassword('delete batch')||!mounted)return;
    _savingBatch=true;
    try{
      await EduTrackApi.instance.request('admin.batches.remove',payload:{'batchId':id,'confirm':true,'confirmPassword':_password});
      await _loadBatches(department);
      _message('Unused batch deleted.');
    }catch(e){_message('Batch deletion not completed: $e');}
    finally{_savingBatch=false;}
  }

  Future<void> _addBatch() async {
    if(_department!=null)await _chooseBatch(_department!);
  }

  Future<void> _linkStudents(Map<String,dynamic> row) async {
    final id=row['id'];
    if(id==null || _classId==null || _savingBatch)return;
    final confirmed=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
      title:const Text('Link unassigned students?'),
      content:Text('Link '+row['unassignedCount'].toString()+' unassigned students from this admission batch to '+(_selectedClassRow()?['className']?.toString()??'the selected class')+'? Existing assignments will not change.'),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),
        FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('Link Students'))],
    ));
    if(confirmed!=true || !mounted)return;
    _savingBatch=true;
    try{
      await EduTrackApi.instance.request('admin.batches.linkStudents',payload:{'batchId':id,'classId':_classId,'confirm':true});
      await _loadDirectory();
      if(_department!=null){await _loadBatches(_department!);if(_batch!=null){await _loadClasses(_department!,_batch!);await _loadRoster(_department!,_batch!);}}
      _message('Unassigned student enrollment refreshed.');
    }catch(e){_message('Enrollment not completed: $e');}
    finally{_savingBatch=false;}
  }

  // Student add/edit/import
  Future<void> _editStudent({AdminStudent? student}) async {
    if (!await _readyDirectory() || !mounted) return;
    if (_departments.isEmpty) { _message('Add a department first.'); return; }
    final name = TextEditingController(text: student?.name ?? '');
    final roll = TextEditingController(text: student?.roll ?? '');
    final email = TextEditingController(text: student?.email ?? '');
    final phone = TextEditingController(text: student?.phone ?? '');
    final parent = TextEditingController(text: student?.parentPhone ?? '');
    final selectedClassId=_classId;
    String department = student?.department ?? _department ?? _departments.first;
    String batch = student?.batch ?? (_department == department && _batch != null ? _batch! : ((_batches[department] ?? []).isNotEmpty ? _batches[department]!.first : ''));
    final navigator = Navigator.of(context, rootNavigator: true);
    final route = DialogRoute<bool>(context: context, themes: InheritedTheme.capture(from: context, to: navigator.context), builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: Text(student == null ? 'Add Student' : 'Edit Student'),
      content: SizedBox(width: 460, child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: name, onChanged: (_) => setDialog(() {}), decoration: const InputDecoration(labelText: 'Student Name')),
        TextField(controller: roll, onChanged: (_) => setDialog(() {}), decoration: const InputDecoration(labelText: 'Roll Number / Student ID')),
        TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email')),
        TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone Number')),
        TextField(controller: parent, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Parent Phone Number')),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(value: department, decoration: const InputDecoration(labelText: 'Department'),
          items: _departments.map((d) => DropdownMenuItem(value: d, child: Text(d))).toList(),
          onChanged: selectedClassId!=null?null:(v) async { if(v==null)return; await _loadBatches(v); if(!ctx.mounted)return; setDialog((){department=v;final bs=_batches[v]??[];batch=bs.isNotEmpty?bs.first:'';}); }),
        const SizedBox(height: 10),
        DropdownButtonFormField<String>(value: batch.isEmpty ? null : batch, decoration: const InputDecoration(labelText: 'Admission Batch'),
          items: (_batches[department] ?? []).map((b) => DropdownMenuItem(value: b, child: Text(_batchRow(department,b)?['label']?.toString()??b))).toList(),
          onChanged: selectedClassId!=null?null:(v) { if (v != null) setDialog(() => batch = v); }),
        if(selectedClassId==null)Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () async {
          final newBatch = await _chooseBatch(department);
          if (newBatch == null || !mounted) return;
          if (!ctx.mounted) return;

          setDialog(() => batch = newBatch);
        }, icon: const Icon(Icons.add), label: const Text('Create a batch'))),
      ]))),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: name.text.trim().isNotEmpty && roll.text.trim().isNotEmpty && batch.isNotEmpty ? () => Navigator.pop(ctx, true) : null, child: const Text('Save Student'))],
    )));
    final result = await navigator.push(route);
    await route.completed;
    if (result == true && mounted) {
      final newRoll = roll.text.trim().toLowerCase();
      final newEmail = email.text.trim().toLowerCase();
      final duplicate = _students.any((s)=>s.roll.toLowerCase()==newRoll && s.roll!=student?.roll);
      if(duplicate){_message('This student ID already exists.');}
      else {
        final existing = student == null ? null : _studentRows[student.roll];
        if(student!=null && existing==null){_message('Student record no longer exists.');}
        else {
          final identityChanged=existing!=null &&
              (newRoll!=_val(existing,'roll_number').trim().toLowerCase() || newEmail!=_val(existing,'email').trim().toLowerCase());
          final approved=!identityChanged || await _confirmPassword('change student login details',
            warning:'This changes the student login ID or email. If the student still uses their original initial password, the new ID becomes their initial password. Their personal password stays the same if already changed. They must sign in again. No changes will be saved if you cancel.',
            failureMessage:'Incorrect password. No student changes were saved.');
          if(approved && mounted){
            var initialPasswordUpdated=false;
            await _saveDirectory(() async {
              String canonicalRoll=newRoll,canonicalEmail=newEmail;
              var identitySaved=false,requiresRecovery=false;
              try{
                if(identityChanged){
                  final identity=await EduTrackApi.instance.request('admin.students.identity.update',payload:{
                    'id':existing[r'$id'],'rollNumber':newRoll,'email':newEmail,'confirmPassword':_password,
                  });
                  identitySaved=identity['changed']==true;
                  initialPasswordUpdated=identity['initialPasswordUpdated']==true;
                  requiresRecovery=identity['requiresRecovery']==true;
                  if(requiresRecovery)throw Exception('Student identity update requires recovery.');
                  final updated=identity['student'];
                  if(updated is! Map || updated['roll_number']==null || updated['email']==null){
                    throw Exception('Identity update response did not include student details.');
                  }
                  canonicalRoll=updated['roll_number'].toString();
                  canonicalEmail=updated['email'].toString();
                  if(mounted && student!=null)setState(()=>_studentCredentials.remove(student.roll));
                }
                await EduTrackApi.instance.request('admin.students.save',payload:{
                  if(existing!=null)'id':existing[r'$id'],
                  'fullName':name.text.trim(),'rollNumber':canonicalRoll,'email':canonicalEmail,
                  'phone':phone.text.trim(),'parentPhone':parent.text.trim(),
                  'departmentId':_departmentId(department),'admissionBatch':_batchYear(batch),if(selectedClassId!=null)'classId':selectedClassId,
                  if(existing!=null)'accountStatus':existing['account_status'],
                });
              }catch(e){
                if(identityChanged){
                  await _loadDirectory();
                  if(mounted && _department!=null){await _loadBatches(_department!);if(_batch!=null){await _loadClasses(_department!,_batch!);await _loadRoster(_department!,_batch!);}}
                  if(requiresRecovery)throw Exception('Student login details require account recovery. Remaining profile edits were not saved. Check the refreshed account before retrying.');
                  if(identitySaved)throw Exception('Login ID or email was updated, but the remaining student details were not saved. '+(initialPasswordUpdated?'The new Student ID is the initial password. ':'')+'Reopen the current record to retry.');
                  throw Exception('Could not confirm the complete identity update. Student records refreshed; check the current login details before retrying.');
                }
                rethrow;
              }
            },student==null?'Student added successfully.':identityChanged?'Student login and profile updated. The student must sign in again.':'Student details updated.',successMessage:()=>initialPasswordUpdated?'Student login and profile updated. The new Student ID is the initial password; sign in and change it.':student==null?'Student added successfully.':identityChanged?'Student login and profile updated. The existing password is unchanged; the student must sign in again.':'Student details updated.');
          }
        }
      }
    }
    name.dispose(); roll.dispose(); email.dispose(); phone.dispose(); parent.dispose();
  }

  bool _importFlowOpen=false;
  String? _importStatus;
  void _setImportStatus(String? status){if(mounted)setState(()=>_importStatus=status);}


  Future<_ImportDestination?> _chooseImportDestination() async {
    if (!await _readyDirectory() || !mounted) return null;
    _setImportStatus(null);
    return showDialog<_ImportDestination>(
      context: context,
      builder: (_) => _ImportDestinationDialog(
        departments: _departments.map((code) => _departmentRows[code])
            .whereType<Map<String, dynamic>>().map((row) => Map<String,dynamic>.of(row)).toList(),
      ),
    );
  }

  Future<void> _importStudents() async {
    if(_importFlowOpen || _savingDirectory)return;
    setState(()=>_importFlowOpen=true);
    _setImportStatus('Loading student directory…');
    try{
      if(!await _readyDirectory() || !mounted)return;
      _ImportDestination? destination;
      if(_classId!=null && _department!=null && _batch!=null){
        final section=_selectedClassRow();
        if(section==null || section['isActive']==false){_message('Select an active class before importing Excel records.');return;}
        destination=_ImportDestination(department:_department!,departmentId:_departmentId(_department!),
          admissionYear:_batchYear(_batch!),classId:_classId!,className:_val(section,'className'));
      }else{
        destination=await _chooseImportDestination();
      }
      if(destination==null || !mounted)return;
      final target=destination;
      final result=await importStudentsFromExcel(context:context,departments:_departments,
        departmentAliases:_departmentAliases,existingRolls:_students.map((s)=>s.roll).toSet(),
        expectedDepartment:target.department,expectedAdmissionYear:target.admissionYear,
        targetClassLabel:target.className,onProgress:_setImportStatus);
      if(result==null || !mounted || result.students.isEmpty)return;
      if(result.students.length>200){_message('Import up to 200 students at a time.');return;}
      if(result.students.any((item)=>item.department!=target.department || _batchYear(item.batch)!=target.admissionYear)){
        _message('Excel students must match this class department and admission year. No records imported.');return;
      }
      if(_savingDirectory){_message('A database save is already in progress.');return;}
      _savingDirectory=true;
      _setImportStatus('Importing ${result.students.length} students…');
      try{
        final rows=result.students.map((item)=>{
          'fullName':item.name,'rollNumber':item.roll,'email':item.email,
          'phone':item.phone,'parentPhone':item.parentPhone,
          'departmentId':target.departmentId,'admissionBatch':target.admissionYear,'classId':target.classId,
        }).toList();
        final imported=await EduTrackApi.instance.request('admin.students.import',payload:{'students':rows});
        final created=imported['createdCount']??0,skipped=imported['skippedCount']??0;
        _setImportStatus('Refreshing student records…');
        final refreshed=await _loadDirectory();
        if(mounted && _department!=null){
          await _loadBatches(_department!);
          if(_batch!=null){await _loadClasses(_department!,_batch!);await _loadRoster(_department!,_batch!);}
        }
        _message(created.toString()+' students imported. '+skipped.toString()+' skipped by database; '+result.duplicates.toString()+' duplicate and '+result.invalid.toString()+' invalid rows skipped in preview.'+(refreshed?'':' Reopen Admin to refresh.'));
      }catch(e){_message('Excel import not completed: $e');}
      finally{_savingDirectory=false;}
    }finally{if(mounted)setState((){_importFlowOpen=false;_importStatus=null;});}
  }

  Future<void> _removeAccounts(String role,List<String> logins) async {
    if(logins.isEmpty)return;
    final cascade = role == 'student';
    final staffRemoval = role == 'staff';
    if(cascade){
      final approved = await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
        title:const Text('Permanently delete students?'),
        content:Text('This permanently deletes '+logins.length.toString()+' selected student account(s) and their linked personal academic records, including attendance and submissions where applicable. This cannot be undone. Shared class records and other students are not being deleted.'),
        actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),
          FilledButton(style:FilledButton.styleFrom(backgroundColor:Colors.red),onPressed:()=>Navigator.pop(ctx,true),child:const Text('Continue to Confirm'))],
      ));
      if(approved!=true || !mounted)return;
    }
    if(staffRemoval){
      final approved=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
        title:const Text('Permanently delete staff?'),
        content:Text('This permanently removes '+logins.length.toString()+' selected staff account(s), their staff profiles and sign-in access. Student attendance, assignments, submissions and other academic records will be preserved. This cannot be undone.'),
        actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),
          FilledButton(style:FilledButton.styleFrom(backgroundColor:Colors.red),onPressed:()=>Navigator.pop(ctx,true),child:const Text('Continue to Confirm'))],
      ));
      if(approved!=true || !mounted)return;
    }
    if(!await _confirmPassword('delete selected $role accounts')||!mounted)return;
    try{
      final rows=role=='student'?_studentRows:_staffRows;
      final ids=logins.map((id)=>rows[id]?[r'$id']?.toString()??'').toList();
      if(ids.any((id)=>id.isEmpty))throw Exception('Select existing registered accounts.');
      final result=await EduTrackApi.instance.request('admin.accounts.delete',payload:{'role':role,'ids':ids,'confirmPassword':_password,if(cascade)'confirmCascade':true,if(staffRemoval)'confirmStaffRemoval':true});
      await _loadDirectory();
      if(mounted && _department!=null){
        await _loadBatches(_department!);
        if(_batch!=null){await _loadClasses(_department!,_batch!);await _loadRoster(_department!,_batch!);}
      }
      _message(cascade ? result['deletedCount'].toString()+' student accounts permanently deleted.' : result['deletedCount'].toString()+' staff accounts permanently removed. Student records retained.');
    }catch(e){await _loadDirectory();_message('Account deletion not completed: $e');}
  }
  Future<void> _deleteStudent(AdminStudent student) => _removeAccounts('student',[student.roll]);
  Future<void> _deleteSelectedStudents() => _removeAccounts('student',_selectedStudents.toList());

  // Staff
  Future<void> _editStaff({AdminStaff? member}) async {
    if (!await _readyDirectory() || !mounted) return;
    if (_departments.isEmpty) { _message('Add a department first.'); return; }
    final name = TextEditingController(text: member?.name ?? '');
    final id = TextEditingController(text: member?.staffId ?? '');
    final email = TextEditingController(text: member?.email ?? '');
    final phone = TextEditingController(text: member?.phone ?? '');
    String department = member?.department ?? _department ?? _departments.first;
    String temporaryPassword = '';
    final navigator = Navigator.of(context, rootNavigator: true);
    final route = DialogRoute<bool>(context: context, themes: InheritedTheme.capture(from: context, to: navigator.context), builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: Text(member == null ? 'Add Staff' : 'Edit Staff'),
      content: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: name, onChanged: (_) => setDialog(() {}), decoration: const InputDecoration(labelText: 'Staff Name')),
        TextField(controller: id, onChanged: (_) => setDialog(() {}), decoration: const InputDecoration(labelText: 'Staff ID')),
        TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email')),
        TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone Number')),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(value: department, decoration: const InputDecoration(labelText: 'Department'), items: _departments.map((d) => DropdownMenuItem(value: d, child: Text(d))).toList(), onChanged: (v) { if (v != null) setDialog(() => department = v); }),
        if (member != null) ...[
          const Divider(height: 28),
          OutlinedButton.icon(onPressed: () async { try { final issued=await _issueTemporary('staff', member.staffId); if(ctx.mounted) setDialog(()=>temporaryPassword=issued['temporaryPassword'].toString()); } catch(e) { _message('Temporary password not issued: $e'); } }, icon: const Icon(Icons.key), label: const Text('Generate Temporary Password')),
          if (temporaryPassword.isNotEmpty) SelectableText(temporaryPassword, style: const TextStyle(color: adminBlue, fontWeight: FontWeight.bold)),
          const Text('Temporary password is valid for five minutes and can be used once.', style: TextStyle(fontSize: 11, color: Colors.blueGrey)),
        ],
      ])),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: name.text.trim().isNotEmpty && id.text.trim().isNotEmpty ? () => Navigator.pop(ctx, true) : null, child: const Text('Save Staff'))],
    )));
    final result = await navigator.push(route);
    await route.completed;
    if(result==true && mounted){
      final newId=id.text.trim().toLowerCase();
      final newEmail=email.text.trim().toLowerCase();
      final duplicate=_staff.any((s)=>s.staffId.toLowerCase()==newId && s.staffId!=member?.staffId);
      if(duplicate){_message('This Staff ID already exists.');}
      else{
        final existing=member==null?null:_staffRows[member.staffId];
        if(member!=null && existing==null){_message('Staff record no longer exists.');}
        else{
          final identityChanged=existing!=null &&
            (newId!=_val(existing,'employee_id').trim().toLowerCase() || newEmail!=_val(existing,'email').trim().toLowerCase());
          final approved=!identityChanged || await _confirmPassword('change staff login details',
            warning:'This changes the staff login ID or email. If the staff member still uses their original initial password, the new ID becomes their initial password. Their personal password stays the same if already changed. They must sign in again. No changes will be saved if you cancel.',
            failureMessage:'Incorrect password. No staff changes were saved.');
          if(approved && mounted){
            var initialPasswordUpdated=false;
            await _saveDirectory(()async{
              String canonicalId=newId,canonicalEmail=newEmail;
              var identitySaved=false,requiresRecovery=false;
              try{
                if(identityChanged){
                  final identity=await EduTrackApi.instance.request('admin.staff.identity.update',payload:{
                    'id':existing[r'$id'],'employeeId':newId,'email':newEmail,'confirmPassword':_password,
                  });
                  identitySaved=identity['changed']==true;
                  initialPasswordUpdated=identity['initialPasswordUpdated']==true;
                  requiresRecovery=identity['requiresRecovery']==true;
                  if(requiresRecovery)throw Exception('Staff identity update requires recovery.');
                  final updated=identity['staff'];
                  if(updated is! Map || updated['employee_id']==null || updated['email']==null){
                    throw Exception('Identity update response did not include staff details.');
                  }
                  canonicalId=updated['employee_id'].toString();
                  canonicalEmail=updated['email'].toString();
                }
                await EduTrackApi.instance.request('admin.staff.save',payload:{
                  if(existing!=null)'id':existing[r'$id'],
                  'fullName':name.text.trim(),'employeeId':canonicalId,'email':canonicalEmail,'phone':phone.text.trim(),
                  'departmentId':_departmentId(department),
                  if(existing!=null)'designation':existing['designation'],
                  if(existing!=null)'accountStatus':existing['account_status'],
                });
              }catch(e){
                if(identityChanged){
                  await _loadDirectory();
                  if(mounted && _department!=null){await _loadBatches(_department!);if(_batch!=null){await _loadClasses(_department!,_batch!);await _loadRoster(_department!,_batch!);}}
                  if(requiresRecovery)throw Exception('Staff login details require account recovery. Remaining profile edits were not saved. Check the refreshed account before retrying.');
                  if(identitySaved)throw Exception('Staff login ID or email was updated, but the remaining staff details were not saved. '+(initialPasswordUpdated?'The new Staff ID is the initial password. ':'')+'Reopen the current record to retry.');
                  throw Exception('Could not confirm the complete staff identity update. Staff records refreshed; check the current login details before retrying.');
                }
                rethrow;
              }
            },member==null?'Staff added.':identityChanged?'Staff login and profile updated. The staff member must sign in again.':'Staff details updated.',successMessage:()=>initialPasswordUpdated?'Staff login and profile updated. The new Staff ID is the initial password; sign in and change it.':member==null?'Staff added.':identityChanged?'Staff login and profile updated. The existing password is unchanged; the staff member must sign in again.':'Staff details updated.');
          }
        }
      }
    }
    name.dispose(); id.dispose(); email.dispose(); phone.dispose();
  }
  Future<void> _deleteStaffMember(AdminStaff member) => _removeAccounts('staff',[member.staffId]);
  Future<void> _deleteSelectedStaff() => _removeAccounts('staff',_selectedStaff.toList());

  // HOD
  Future<void> _editHod(String department) async {
    final c = TextEditingController(text: _hods[department] ?? '');
    final value = await showDialog<String>(context: context, builder: (ctx) => AlertDialog(
      title: Text('Assign HOD · $department'), content: TextField(controller: c, decoration: const InputDecoration(labelText: 'HOD name or Staff ID')),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')), FilledButton(onPressed: () { if (c.text.trim().isNotEmpty) Navigator.pop(ctx, c.text.trim()); }, child: const Text('Save'))],
    ));
    c.dispose();
    if (value != null && mounted) {
      final matches = _staff.where((m) => m.department == department && (m.name.toLowerCase() == value.toLowerCase() || m.staffId.toLowerCase() == value.toLowerCase())).toList();
      if (matches.length != 1) { _message('Enter the unique Staff ID of a registered member in this department.'); return; }
      await _saveDirectory(() async {
        final row = _staffRows[matches.single.staffId];
        if (row == null) throw Exception('Staff member not found.');
        await EduTrackApi.instance.request('admin.departments.assignHod', payload: {'departmentId': _departmentId(department), 'staffId': row[r'$id']});
      }, 'HOD assignment updated.');
    }
  }
  Future<void> _removeHod(String department) async {
    if((_hods[department]??'').isEmpty || !await _confirmPassword('remove the HOD') || !mounted)return;
    try {await EduTrackApi.instance.request('admin.departments.assignHod',payload:{'departmentId':_departmentId(department),'staffId':null,'confirmPassword':_password});await _loadDirectory();_message('HOD removed.');}
    catch(e){_message('HOD not removed: $e');}
  }
  Future<void> _deleteSelectedHods() async {
    if(_selectedHods.isEmpty || !await _confirmPassword('remove selected HOD assignments') || !mounted)return;
    try {for(final d in _selectedHods.toList()){await EduTrackApi.instance.request('admin.departments.assignHod',payload:{'departmentId':_departmentId(d),'staffId':null,'confirmPassword':_password});}await _loadDirectory();_message('Selected HOD assignments removed.');}
    catch(e){_message('HOD removal not completed: $e');}
  }

  List<Map<String,dynamic>> _mappedRows(dynamic data) => data is List ? data.map((r)=>Map<String,dynamic>.from(r as Map)).toList() : [];
  Future<void> _loadAdminNotices() async {
    try {
      final result=await EduTrackApi.instance.request('admin.notices.list');
      if(!mounted)return;
      setState(() {
        _notices.clear();
        for(final row in _mappedRows(result['notices'])){
          final files=_mappedRows(row['attachments']);
          _notices.add(_AdminNotice(_val(row,r'$id'),_val(row,'title'),files.isEmpty?'No attachment':files.map((f)=>_val(f,'file_name')).join(', '),_val(row,r'$createdAt')));
        }
        _selectedNotices.clear();
      });
    }catch(e){_message('Could not load notices: $e');}
  }
  bool _activityLoading = false, _activityDismissing = false;
  String? _activityError;
  Future<void> _loadSecurityEvents() async {
    if(_activityLoading || !mounted)return;
    setState((){_activityLoading=true;_activityError=null;_events.clear();_selectedEvents.clear();});
    try{
      final result=await EduTrackApi.instance.request('admin.activity.list',payload:{'limit':100});
      if(!mounted)return;
      setState((){
        _events.clear();
        for(final row in _mappedRows(result['logs'])){
          final id=_val(row,r'$id');
          if(id.isNotEmpty)_events.add(_AdminEvent(id,_val(row,'action'),_val(row,'entity_type'),_val(row,r'$createdAt')));
        }
        _selectedEvents.clear();
      });
    }catch(e){if(mounted)setState(()=>_activityError='Could not load recent activities: $e');}
    finally{if(mounted)setState(()=>_activityLoading=false);}
  }

  // Notices and notifications
  Future<void> _addNotice() async {
    if(_publishingNotice)return;
    final title = TextEditingController(); PlatformFile? picked;
    final created = await showDialog<bool>(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: const Text('Publish Notice'), content: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: title, onChanged: (_) => setDialog(() {}), decoration: const InputDecoration(labelText: 'Notice title')),
        const SizedBox(height: 12), OutlinedButton.icon(onPressed: () async { final result = await FilePicker.pickFiles(type: FileType.any); if (result.isNotEmpty && mounted) setDialog(() => picked = result.first); }, icon: const Icon(Icons.attach_file), label: Text(picked?.name ?? 'Choose media from device')),
        if (picked != null) Align(alignment: Alignment.centerLeft, child: Text(picked!.name, style: const TextStyle(fontSize: 12))),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')), FilledButton(onPressed: title.text.trim().isEmpty && picked == null ? null : () => Navigator.pop(ctx, true), child: const Text('Publish'))],
    )));
    if(created==true && mounted) {
      final t=title.text.trim().isEmpty?picked!.name:title.text.trim();
      try {
        final api=EduTrackApi.instance;
        setState((){_publishingNotice=true;_noticeLabel='Preparing files';_noticeProgress=null;});
        final files=await api.prepareAttachments(picked==null?<PlatformFile>[]:[picked!],entityType:'notice');
        if(mounted)setState(()=>_noticeLabel='Publishing');
        final response=await api.request('admin.notices.save',payload:{'title':t,'content':t,'audience':'all','isPublished':true});
        final id=Map<String,dynamic>.from(response['notice'] as Map)[r'$id'].toString();
        final errors=await api.uploadAttachments('notice',id,files,onProgress:(label,progress){if(mounted)setState((){_noticeLabel=label;_noticeProgress=progress;});});
        await _loadAdminNotices();
        _message(errors.isEmpty?'Notice published.':'Notice saved; attachment failed: ${errors.join('; ')}');
      }catch(e){_message('Notice not completed: $e');}
      finally{if(mounted)setState(()=>_publishingNotice=false);}
    }
    title.dispose();
  }
  Future<void> _deleteSelectedNotices() async {
    if(_selectedNotices.isEmpty||!await _confirmPassword('delete selected notices')||!mounted)return;
    try {await EduTrackApi.instance.request('admin.notices.delete',payload:{'ids':_selectedNotices.toList(),'confirmPassword':_password});await _loadAdminNotices();_message('Selected notices deleted.');}
    catch(e){_message('Notices not deleted: $e');}
  }
  Future<void> _deleteSelectedEvents() async {
    if(_activityDismissing || _activityLoading || _selectedEvents.isEmpty)return;
    final ids=_selectedEvents.toList();
    if(!await _confirmPassword('delete selected notifications') || !mounted)return;
    setState(()=>_activityDismissing=true);
    try{
      final result=await EduTrackApi.instance.request('admin.activity.dismiss',payload:{'ids':ids,'confirmPassword':_password});
      await _loadSecurityEvents();
      _message(result['dismissedCount'].toString()+' notifications dismissed. Security audit logs retained.');
    }catch(e){_message('Notifications not deleted: $e');}
    finally{if(mounted)setState(()=>_activityDismissing=false);}
  }

  // Settings
  Future<void> _changePassword() async {
    final old = TextEditingController(); final next = TextEditingController();
    final result = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Change Admin Password'), content: Column(mainAxisSize: MainAxisSize.min, children: [
        TextField(controller: old, obscureText: true, decoration: const InputDecoration(labelText: 'Current password')),
        const SizedBox(height: 10), TextField(controller: next, obscureText: true, decoration: const InputDecoration(labelText: 'New password')),
        const SizedBox(height: 8), const Text('The new password needs at least 8 characters, uppercase, lowercase, a number and a symbol.', style: TextStyle(fontSize: 12, color: Colors.blueGrey)),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')), FilledButton(onPressed: () { if (old.text.isNotEmpty && next.text.length >= 8) Navigator.pop(ctx, true); }, child: const Text('Update'))],
    ));
    if(result==true&&mounted) { try {
      await EduTrackApi.instance.changePassword(next.text,currentPassword:old.text);
      if(mounted)setState(()=>_password=next.text);
      _message('Admin password updated.');
    } catch(e){_message('Password not changed: $e');} }
    old.dispose(); next.dispose();
  }
  void _logout() { widget.onLogout(); }

  // Reusable UI
  Widget _heading(String title, String subtitle) => Padding(padding: const EdgeInsets.only(bottom: 18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    Text(title, style: const TextStyle(fontSize: 23, fontWeight: FontWeight.bold, color: adminText)), const SizedBox(height: 5), Text(subtitle, style: const TextStyle(color: Colors.blueGrey)),
  ]));
  Widget _menuTile(String title, String subtitle, IconData icon, VoidCallback tap) => Card(color: Colors.white, elevation: 0, margin: const EdgeInsets.only(bottom: 10), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: Color(0xFFE8ECF5))), child: ListTile(
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 5), leading: CircleAvatar(backgroundColor: const Color(0xFFEEF1FF), child: Icon(icon, color: adminBlue)),
    title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, color: adminText)), subtitle: Text(subtitle), trailing: const Icon(Icons.chevron_right), onTap: tap,
  ));
  Widget _selectionActions({required int selectedCount, required int totalCount, required VoidCallback onSelectAll, required VoidCallback onCancel, required VoidCallback onDelete}) {
    final all = totalCount > 0 && selectedCount == totalCount;
    return Column(children: [Row(children: [TextButton.icon(onPressed: onSelectAll, icon: const Icon(Icons.select_all), label: Text(all ? 'Deselect All' : 'Select All')), const Spacer(), if (selectedCount > 0) Text('$selectedCount selected', style: const TextStyle(color: adminBlue, fontWeight: FontWeight.w600))]),
      if (selectedCount > 0) Row(children: [TextButton(onPressed: onCancel, child: const Text('Cancel')), const Spacer(), FilledButton.tonalIcon(onPressed: onDelete, icon: const Icon(Icons.delete_outline), label: const Text('Delete Selected'))])]);
  }
  Widget _adminHomeCard({required String title, required String description, required IconData icon, required VoidCallback? onTap}) => Card(color: Colors.white, elevation: 0, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: BorderSide(color: Colors.grey.shade200)), clipBehavior: Clip.antiAlias, child: InkWell(onTap: onTap, child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
    Container(padding: const EdgeInsets.all(12), decoration: BoxDecoration(color: const Color(0xFFEEF1FF), borderRadius: BorderRadius.circular(14)), child: Icon(icon, color: adminBlue, size: 28)), const SizedBox(height: 16),
    Text(title, style: const TextStyle(color: adminText, fontSize: 17, fontWeight: FontWeight.bold)), const SizedBox(height: 6), Flexible(child: LayoutBuilder(builder: (context,constraints)=>FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: ConstrainedBox(constraints: BoxConstraints(maxWidth:constraints.maxWidth), child: Text(description, style: TextStyle(color: Colors.blueGrey.shade600, fontSize: 11), maxLines: 3, overflow: TextOverflow.ellipsis))))),
  ]))));

  Widget _home() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    _heading('Admin Dashboard', 'Welcome to EduTrack Admin Workspace.'), const SizedBox(height: 8),
    GridView.count(crossAxisCount: 2, crossAxisSpacing: 12, mainAxisSpacing: 12, childAspectRatio: 0.85, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), children: [
      _adminHomeCard(title: 'Departments', description: 'Manage departments, students, staff and HODs', icon: Icons.apartment, onTap: () => _go('Departments')),
      _adminHomeCard(title: 'Upload Student Data', description: 'Import student records from an Excel sheet', icon: Icons.table_view, onTap: _importFlowOpen?null:_importStudents),
      _adminHomeCard(title: 'Notices', description: 'Publish and manage college notices', icon: Icons.campaign, onTap: () => _go('Notices')),
      _adminHomeCard(title:'Complaint Box',description:'View and moderate campus complaints',icon:Icons.feedback_outlined,onTap:()=>Navigator.of(context).push(MaterialPageRoute<void>(builder:(_)=>const ComplaintBoxScreen(role:'admin')))),
    ]),
  ]);

  Widget _departmentsPage() {
    if (_department != null) {
      if (_section == 'Classes' && _batch!=null) return _classId==null?_classListPage():_studentListPage();
      if (_section == 'Staff') return _staffPage();
      if (_section == 'HOD') return _hodPage();
      return _departmentPage();
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('Departments', 'Choose a department to manage its records.'),
      GridView.builder(shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), itemCount: _departments.length + 1,
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, crossAxisSpacing: 12, mainAxisSpacing: 12, mainAxisExtent: 205),
        itemBuilder: (ctx, index) {
          if (index == _departments.length) return InkWell(onTap: _addDepartment, borderRadius: BorderRadius.circular(16), child: Container(decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: adminBlue, width: 1.4)), child: const Column(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(Icons.add_circle_outline, size: 36, color: adminBlue), SizedBox(height: 10), Text('Add Department', style: TextStyle(color: adminBlue, fontWeight: FontWeight.bold))])));
          final d = _departments[index]; final sc = _students.where((s) => s.department == d).length; final stc = _staff.where((s) => s.department == d).length;
          return Container(
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFE8ECF5))),
            child: Column(children: [
              Expanded(child: InkWell(
                onTap: () { setState(() { _department = d; _section = null; _batch = null; }); _loadBatches(d); },
                borderRadius: const BorderRadius.vertical(top: Radius.circular(16)),
                child: Padding(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8), child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.apartment, size: 36, color: adminBlue),
                    const SizedBox(height: 8),
                    Text(d, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.bold, color: adminText)),
                    const SizedBox(height: 5),
                    Text('$sc students · $stc staff', textAlign: TextAlign.center, style: const TextStyle(color: Colors.blueGrey, fontSize: 11)),
                  ],
                )),
              )),
              const Divider(height: 1, indent: 8, endIndent: 8),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 3),
                child: Row(children: [
                  Expanded(child: TextButton(key: ValueKey('department-edit-$d'), style: TextButton.styleFrom(foregroundColor: adminBlue, padding: EdgeInsets.zero, minimumSize: const Size(0, 44)), onPressed: () => _editDepartment(d), child: const Text('Edit'))),
                  Expanded(child: TextButton(key: ValueKey('department-delete-$d'), style: TextButton.styleFrom(foregroundColor: Colors.red.shade700, padding: EdgeInsets.zero, minimumSize: const Size(0, 44)), onPressed: () => _removeDepartment(d), child: const Text('Delete'))),
                ]),
              ),
            ]),
          );
        }),
    ]);
  }

  Widget _departmentPage() {
    final d = _department!;
    final stc = _staff.where((s) => s.department == d).length;
    return Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      _heading('$d Department','Manage admission batches, staff and department leadership.'),
      _batchListPage(),
      const SizedBox(height:16),
      _menuTile('Staff','$stc staff records',Icons.school,()=>setState(()=>_section='Staff')),
      _menuTile('HOD',(_hods[d]??'').isEmpty?'No HOD assigned':_hods[d]!,Icons.manage_accounts,()=>setState(()=>_section='HOD')),
    ]);
  }

  Widget _batchListPage() {
    final d=_department!;final batches=_batchRows[d]??[];
    return Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      const Text('Admission Batches',style:TextStyle(fontWeight:FontWeight.bold,fontSize:17)),
      const SizedBox(height:8),
      SizedBox(width:double.infinity,child:FilledButton.icon(onPressed:_loadingBatches?null:_addBatch,icon:const Icon(Icons.add),label:const Text('Add New Batch'))),
      const SizedBox(height:16),
      if(_loadingBatches)const Center(child:CircularProgressIndicator())
      else if(_batchError!=null)...[Text(_batchError!),TextButton(onPressed:()=>_loadBatches(d),child:const Text('Retry'))]
      else if(batches.isEmpty)const Card(color:Colors.white,child:Padding(padding:EdgeInsets.all(22),child:Center(child:Text('No admission batches available.'))))
      else ...batches.map((row){
        final b=_batchLabel(row['admissionBatch']);
        return Card(color:Colors.white,elevation:0,margin:const EdgeInsets.only(bottom:10),
          child:ListTile(leading:const Icon(Icons.calendar_month,color:adminBlue),
            title:Text(row['legacy']==true?b:_val(row,'label'),style:const TextStyle(fontWeight:FontWeight.bold)),
            subtitle:Text(row['studentCount'].toString()+' students'+(row['legacy']==true?' • Unregistered cohort':'')),
            onTap:()=>_openBatch(d,b),
            trailing:Row(mainAxisSize:MainAxisSize.min,children:[
              TextButton(onPressed:()=>_openBatch(d,b),child:const Text('Classes')),
              PopupMenuButton<String>(tooltip:'Batch options',onSelected:(value){
                if(value=='edit')_chooseBatch(d,row:row);
                if(value=='delete')_removeBatch(d,row);
              },itemBuilder:(ctx)=>[
                PopupMenuItem(value:'edit',child:Text(row['id']==null?'Edit Batch':'Edit')),
                PopupMenuItem(value:'delete',child:Text(row['id']==null?'Delete Batch':'Delete')),
              ]),
            ])));
      }),
    ]);
  }

  Widget _classListPage(){
    final d=_department!,b=_batch!;
    final batch=_batchRow(d,b);
    final batchId=batch?['id'];
    final classes=(_classRows[batchId]??[]).where((row)=>row['isActive']!=false).toList();
    return Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      _heading('Classes',d+' • '+(batch?['label']?.toString()??b)),
      ...[
        SizedBox(width:double.infinity,child:FilledButton.icon(onPressed:_savingClass?null:()=>_editClass(),icon:const Icon(Icons.add),label:const Text('Add Class'))),
        const SizedBox(height:12),
        if(_loadingClasses)const Center(child:CircularProgressIndicator())
        else if(_classError!=null)...[Text(_classError!),TextButton(onPressed:()=>_loadClasses(d,b),child:const Text('Retry'))]
        else if(classes.isEmpty)const Card(color:Colors.white,child:Padding(padding:EdgeInsets.all(22),child:Text('No classes in this batch.')))
        else ...classes.map((row)=>Card(color:Colors.white,elevation:0,margin:const EdgeInsets.only(bottom:10),
          child:ListTile(leading:const Icon(Icons.school_outlined,color:adminBlue),title:Text(_val(row,'className'),style:const TextStyle(fontWeight:FontWeight.bold)),
            subtitle:Text(row['studentCount'].toString()+' students'+(row['legacy']==true?' • Existing class':'')),
            onTap:()=>_openClass(row),trailing:PopupMenuButton<String>(tooltip:'Class options',
              onSelected:(value){
                if(value=='edit')_editClass(row:row);
                if(value=='remove')_removeClass(row);
              },
              itemBuilder:(ctx)=>const [
                PopupMenuItem(value:'edit',child:Text('Edit')),
                PopupMenuItem(value:'remove',child:Text('Remove')),
              ],
            )))),
      ],
    ]);
  }

  Widget _studentListPage() {
    final d = _department!, b = _batch!;
    final row = _batchRow(d,b);
    final students = _students.where((s)=>s.department==d && s.batch==b &&
      (_rosterIds?.contains(_val(_studentRows[s.roll]??{},r'$id'))??false)).toList();
    if(_loadingRoster)return const Center(child:CircularProgressIndicator());
    if(_rosterError!=null)return Column(children:[Text(_rosterError!),TextButton(onPressed:()=>_loadRoster(d,b),child:const Text('Retry'))]);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading(_selectedClassRow()?['className']?.toString()??'Class',students.length.toString()+' student records'),
      if(row?['id']!=null && (row?['unassignedCount'] as num? ?? 0)>0)
        SizedBox(width:double.infinity,child:OutlinedButton.icon(onPressed:()=>_linkStudents(row!),icon:const Icon(Icons.link),label:const Text('Link Unassigned Students'))),
      SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: () => _editStudent(), icon: const Icon(Icons.person_add_alt_1), label: const Text('Add Student'))),
      SizedBox(width: double.infinity, child: OutlinedButton.icon(onPressed: _importFlowOpen?null:_importStudents, icon: const Icon(Icons.upload_file), label: const Text('Import Students from Excel'))),
      _selectionActions(selectedCount: _selectedStudents.where((id) => students.any((s) => s.roll == id)).length, totalCount: students.length,
        onSelectAll: () => setState(() { final ids = students.map((s) => s.roll); if (ids.every(_selectedStudents.contains)) { _selectedStudents.removeAll(ids); } else { _selectedStudents.addAll(ids); } }),
        onCancel: () => setState(() => _selectedStudents.clear()), onDelete: _deleteSelectedStudents),
      if (students.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(22), child: Center(child: Text('No students in this batch.')))),
      ...students.map((s) => Card(color: Colors.white, elevation: 0, margin: const EdgeInsets.only(bottom: 10), child: Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Column(children: [
        CheckboxListTile(value: _selectedStudents.contains(s.roll), onChanged: (v) => setState(() { if (v == true) { _selectedStudents.add(s.roll); } else { _selectedStudents.remove(s.roll); } }),
          secondary: const CircleAvatar(backgroundColor: Color(0xFFEEF1FF), child: Icon(Icons.person, color: adminBlue)),
          title: Text(s.name, style: const TextStyle(fontWeight: FontWeight.bold)), subtitle: Text('${s.roll}\n${s.email}', maxLines: 2), isThreeLine: true, controlAffinity: ListTileControlAffinity.leading),
        Padding(padding: const EdgeInsets.fromLTRB(16, 0, 8, 8), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _credentialInfo(s.roll),
          Row(children: [Expanded(child: Text(s.roll, style: const TextStyle(color: Colors.blueGrey, fontSize: 11))),
            IconButton(tooltip: 'View details', onPressed: () => _showStudent(s), icon: const Icon(Icons.visibility_outlined, color: adminBlue)),
            IconButton(tooltip: 'Generate 5-minute password', onPressed: () => _generateStudentTemporaryPassword(s), icon: const Icon(Icons.key, color: Colors.deepOrange)),
            IconButton(tooltip: 'Edit student', onPressed: () => _editStudent(student: s), icon: const Icon(Icons.edit_outlined, color: adminBlue)),
            IconButton(tooltip: 'Delete student', onPressed: () => _deleteStudent(s), icon: const Icon(Icons.delete_outline, color: Colors.red)),
          ]),
        ])),
      ])))),
      const Padding(padding: EdgeInsets.only(top: 4), child: Text('Temporary passwords are single-use and expire after five minutes.', style: TextStyle(fontSize: 11, color: Colors.blueGrey))),
    ]);
  }

  void _showStudent(AdminStudent s) => showDialog<void>(context: context, builder: (ctx) => AlertDialog(title: Text(s.name), content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
    Text('Roll number: ${s.roll}'), Text('Email: ${s.email}'), Text('Phone: ${s.phone}'), Text('Parent phone: ${s.parentPhone}'), Text('Department: ${s.department}'), Text('Batch: ${s.batch}'),
  ]), actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close'))]));

  Widget _staffPage() {
    final d = _department!; final members = _staff.where((s) => s.department == d).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('$d Staff', 'Staff details assigned to this department.'),
      SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: () => _editStaff(), icon: const Icon(Icons.person_add_alt_1), label: const Text('Add Staff'))),
      _selectionActions(selectedCount: _selectedStaff.where((id) => members.any((s) => s.staffId == id)).length, totalCount: members.length,
        onSelectAll: () => setState(() { final ids = members.map((s) => s.staffId); if (ids.every(_selectedStaff.contains)) { _selectedStaff.removeAll(ids); } else { _selectedStaff.addAll(ids); } }),
        onCancel: () => setState(() => _selectedStaff.clear()), onDelete: _deleteSelectedStaff),
      if (members.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(22), child: Center(child: Text('No staff records are available for this department.')))),
      ...members.map((m) => Card(color: Colors.white, elevation: 0, margin: const EdgeInsets.only(bottom: 10), child: CheckboxListTile(
        value: _selectedStaff.contains(m.staffId), onChanged: (v) => setState(() { if (v == true) { _selectedStaff.add(m.staffId); } else { _selectedStaff.remove(m.staffId); } }),
        secondary: const CircleAvatar(backgroundColor: Color(0xFFEEF1FF), child: Icon(Icons.school, color: adminBlue)),
        title: Text(m.name, style: const TextStyle(fontWeight: FontWeight.bold)), subtitle: Text('Staff ID: ${m.staffId}\n${m.email}\nPhone: ${m.phone}'), isThreeLine: true,
      ))),
      ...members.map((m) => Row(children: [Expanded(child: Text(m.staffId, style: const TextStyle(color: Colors.blueGrey, fontSize: 12))), IconButton(tooltip: 'Edit staff', onPressed: () => _editStaff(member: m), icon: const Icon(Icons.edit_outlined, color: adminBlue)), IconButton(tooltip: 'Delete staff', onPressed: () => _deleteStaffMember(m), icon: const Icon(Icons.delete_outline, color: Colors.red))])),
    ]);
  }

  Widget _hodPage() {
    final d = _department!; final hod = _hods[d] ?? ''; final assigned = hod.isNotEmpty;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      _heading('$d · HOD', 'Assign and manage the Head of Department.'),
      _selectionActions(selectedCount: _selectedHods.contains(d) ? 1 : 0, totalCount: assigned ? 1 : 0,
        onSelectAll: () => setState(() { if (_selectedHods.contains(d)) { _selectedHods.remove(d); } else if (assigned) { _selectedHods.add(d); } }), onCancel: () => setState(() => _selectedHods.clear()), onDelete: _deleteSelectedHods),
      Card(color: Colors.white, elevation: 0, child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Icon(Icons.manage_accounts, size: 38, color: adminBlue), const SizedBox(height: 12), Text(assigned ? hod : 'No HOD assigned', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: adminText)),
        const SizedBox(height: 5), Text('Department: $d', style: const TextStyle(color: Colors.blueGrey)), const SizedBox(height: 18),
        Row(children: [Expanded(child: OutlinedButton.icon(onPressed: () => _editHod(d), icon: const Icon(Icons.edit_outlined), label: Text(assigned ? 'Edit HOD' : 'Assign HOD'))), if (assigned) ...[const SizedBox(width: 8), IconButton(tooltip: 'Remove HOD', onPressed: () => _removeHod(d), icon: const Icon(Icons.delete_outline, color: Colors.red))]]),
      ]))),
    ]);
  }

  Widget _noticesPage() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    _heading('College Notices', 'Publish notices and manage their attachments.'),
    SizedBox(width: double.infinity, child: OutlinedButton.icon(onPressed: _publishingNotice?null:_addNotice, icon: const Icon(Icons.upload_file), label: const Text('Upload Notice / Media'))),
    if(_publishingNotice)Padding(padding:const EdgeInsets.symmetric(vertical:12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[Text(_noticeLabel),const SizedBox(height:8),LinearProgressIndicator(value:_noticeProgress,semanticsLabel:'Notice upload progress'),if(_noticeProgress!=null)Text('${(_noticeProgress!*100).floor()}%')])),
    _selectionActions(selectedCount: _selectedNotices.length, totalCount: _notices.length,
      onSelectAll: () => setState(() { if (_selectedNotices.length == _notices.length && _notices.isNotEmpty) { _selectedNotices.clear(); } else { _selectedNotices.addAll(_notices.map((n) => n.id)); } }),
      onCancel: () => setState(() => _selectedNotices.clear()), onDelete: _deleteSelectedNotices),
    if (_notices.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(24), child: Center(child: Text('No notices have been published.')))),
    ..._notices.map((n) => Card(color: Colors.white, elevation: 0, child: CheckboxListTile(value: _selectedNotices.contains(n.id), onChanged: (v) => setState(() { if (v == true) { _selectedNotices.add(n.id); } else { _selectedNotices.remove(n.id); } }), title: Text(n.title, style: const TextStyle(fontWeight: FontWeight.w700)), subtitle: Text('${n.fileName}\n${n.createdAt}'), secondary: const Icon(Icons.campaign, color: adminBlue), isThreeLine: true))),
  ]);

  Widget _notificationsPage() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    _heading('Recent Activities', 'Security events and account activity.'),
    if(_activityLoading)const Center(child:CircularProgressIndicator())
    else if(_activityError!=null)...[Text(_activityError!),TextButton(onPressed:_loadSecurityEvents,child:const Text('Retry'))]
    else ...[
    _selectionActions(selectedCount: _selectedEvents.length, totalCount: _events.length,
      onSelectAll: () => setState(() { if (_selectedEvents.length == _events.length && _events.isNotEmpty) { _selectedEvents.clear(); } else { _selectedEvents.addAll(_events.map((e) => e.id)); } }),
      onCancel: () => setState(() => _selectedEvents.clear()), onDelete: _deleteSelectedEvents),
    if (_events.isEmpty) const Card(color: Colors.white, child: Padding(padding: EdgeInsets.all(24), child: Text('No notifications available.'))),
    ..._events.map((e) => Card(color: Colors.white, elevation: 0, child: CheckboxListTile(value: _selectedEvents.contains(e.id), onChanged: (v) => setState(() { if (v == true) { _selectedEvents.add(e.id); } else { _selectedEvents.remove(e.id); } }), title: Text(e.title, style: const TextStyle(fontWeight: FontWeight.w700)), subtitle: Text('${e.details}\n${e.createdAt}'), secondary: const Icon(Icons.security, color: adminBlue), isThreeLine: true))),
    const Padding(padding: EdgeInsets.only(top:8),child:Text('Deleting notifications requires the current Admin password and retains the security audit log.',style:TextStyle(color:Colors.blueGrey,fontSize:12))),
    ],
  ]);

  Widget _settingsPage() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    _heading('Settings', 'Manage your Admin account.'),
    _menuTile('Change Password', 'Update your Admin password', Icons.lock_reset, _changePassword),
    _menuTile('Sign Out', 'End the current Admin session', Icons.logout, _logout),
  ]);

  Widget _content() {
    if (_page == 'Home') return _home();
    if (_page == 'Departments') return _departmentsPage();
    if (_page == 'Notices') return _noticesPage();
    if (_page == 'Notifications') return _notificationsPage();
    if (_page == 'Settings') return _settingsPage();
    return _home();
  }

  @override
  Widget build(BuildContext context) {
    String title = _department ?? _page;
    if (_department != null && _section != null) {
      title = _department! + ' - ' + _section!;
    }
    if (_department != null && _batch != null) {
      final batchRow = _batchRow(_department!, _batch!);
      final batchLabel = batchRow == null ? _batch! : (batchRow['label']?.toString() ?? _batch!);
      title = _department! + ' - ' + batchLabel;
    }
    if (_classId != null) {
      final classRow = _selectedClassRow();
      title = classRow == null ? 'Students' : (classRow['className']?.toString() ?? 'Students');
    }
    return PopScope<Object?>(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (!didPop) _handleSystemBack();
      },
      child: Scaffold(
      backgroundColor: adminBg,
      appBar: AppBar(leading: _isNested ? IconButton(onPressed: _goBack, icon: const Icon(Icons.arrow_back)) : null, title: Text(title, style: const TextStyle(fontWeight: FontWeight.bold)), backgroundColor: Colors.white, foregroundColor: adminText, elevation: 0),
      body: SafeArea(child: Column(children:[
        if(_departmentDeletionMaintenance) Padding(padding:const EdgeInsets.fromLTRB(16,8,16,4),child:Card(child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
          Text(_pendingDepartmentDeletion==null?'EduTrack temporarily paused':'Pending deletion: ${_pendingDepartmentDeletion!['departmentCode']}',style:const TextStyle(fontWeight:FontWeight.bold)),
          const Text('A confirmed department deletion must finish before normal operations resume.'),
          if(_checkingDeletionStatus)const LinearProgressIndicator(),
          if(_pendingDepartmentDeletion?['canTakeover']==true)...[
            const Text('This job was confirmed by another Admin. Review recovery only if that administrator cannot resume.'),
            FilledButton(onPressed:_savingDirectory||_checkingDeletionStatus?null:_openDepartmentTakeoverDialog,child:const Text('Review ownership recovery')),
            TextButton(onPressed:_savingDirectory||_checkingDeletionStatus?null:()=>_checkDeletionStatus(refreshDirectory:true),child:const Text('Check deletion status')),
          ] else if(_pendingDepartmentDeletion!=null)FilledButton(onPressed:_savingDirectory||_checkingDeletionStatus?null:()=>_openDepartmentDeleteDialog(_pendingDepartmentDeletion!['departmentId'].toString(),_pendingDepartmentDeletion!['departmentCode'].toString()),child:const Text('Resume deletion'))
          else TextButton(onPressed:_checkingDeletionStatus?null:()=>_checkDeletionStatus(refreshDirectory:true),child:const Text('Check deletion status')),
        ])))),
        if(_importStatus!=null) Padding(padding:const EdgeInsets.fromLTRB(16,8,16,4),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[Text(_importStatus!,style:const TextStyle(fontWeight:FontWeight.w600)),const SizedBox(height:6),const LinearProgressIndicator()])),
        Expanded(child:SingleChildScrollView(padding: const EdgeInsets.all(16), child: _content())),
      ])),
      bottomNavigationBar: NavigationBar(selectedIndex: _tab, backgroundColor: Colors.white, indicatorColor: const Color(0xFFEEF1FF), onDestinationSelected: (i) => _go(['Home', 'Notifications', 'Settings'][i]), destinations: const [
        NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home'),
        NavigationDestination(icon: Icon(Icons.notifications_outlined), selectedIcon: Icon(Icons.notifications), label: 'Notifications'),
        NavigationDestination(icon: Icon(Icons.settings_outlined), selectedIcon: Icon(Icons.settings), label: 'Settings'),
      ]),
      ),
    );
  }
}

