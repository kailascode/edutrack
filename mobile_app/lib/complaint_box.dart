import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import 'edutrack_api.dart';
import 'material_preview.dart';

const _visibilityWarning =
    'Complaints are visible to every signed-in Admin, Staff and Student. Only your role is shown. '
    'Do not include names, roll numbers, phone numbers, emails, private records, faces or identifying details in text or attachments. '
    'Attached files are given neutral names, but their contents may still identify someone.';
const _extensions = ['pdf','doc','docx','ppt','pptx','xls','xlsx','txt','zip','png','jpg','jpeg','webp','mp4','mp3','m4a'];

String neutralComplaintAttachmentName(String original,int position) {
  final extension=original.split('.').last.toLowerCase();
  if(position<1||position>5||!_extensions.contains(extension)) {
    throw const FormatException('Unsupported complaint attachment.');
  }
  return 'complaint-attachment-$position.$extension';
}

List<int> missingComplaintPositions(int expected,Iterable<String> names) {
  if(expected<0||expected>5)throw const FormatException('Invalid attachment count.');
  final occupied=<int>{};
  for(final name in names){
    final match=RegExp(r'^complaint-attachment-([1-5])\.([a-z0-9]+)$').firstMatch(name);
    if(match==null)throw const FormatException('Invalid attachment name.');
    final position=int.parse(match.group(1)!);
    if(position>expected||!occupied.add(position))throw const FormatException('Invalid attachment position.');
  }
  return [for(var i=1;i<=expected;i++)if(!occupied.contains(i))i];
}

class _Attachment {
  final String id,name,mimeType;
  final int size;
  const _Attachment(this.id,this.name,this.mimeType,this.size);
  factory _Attachment.fromJson(Map raw){
    final id=raw['attachmentId'],name=raw['fileName'],size=raw['fileSize'],mime=raw['mimeType'];
    if(id is! String||id.isEmpty||name is! String||name.isEmpty||size is! num||size<=0)throw const FormatException('Invalid complaint attachment.');
    return _Attachment(id,name,mime is String?mime:'application/octet-stream',size.toInt());
  }
}
int? parseComplaintCount(dynamic value) => value is int && value >= 0 ? value : null;

Future<int?> fetchComplaintUnreadCount() async {
  try {
    final result=await EduTrackApi.instance.request('complaints.unread.count');
    return parseComplaintCount(result['unreadCount']);
  } catch (_) { return null; }
}

class _Complaint {
  final String id,body,authorRole,createdAt,status;
  final DateTime? expiresAt;
  final bool isMine,canDelete;
  final int expectedAttachments;
  final int? viewCount;
  final List<_Attachment> attachments;
  const _Complaint({required this.id,required this.body,required this.authorRole,required this.createdAt,required this.status,required this.isMine,required this.canDelete,required this.expectedAttachments,required this.attachments,this.expiresAt,this.viewCount});
  bool get isDraft=>status=='draft';
  bool get isDeleting=>status=='deleting';
  factory _Complaint.fromJson(Map raw){
    final id=raw['id'],body=raw['body'],role=raw['authorRole'],status=raw['status']??'published';
    if(id is! String||id.isEmpty||body is! String||body.trim().isEmpty||!['staff','student'].contains(role)||!['draft','published','deleting'].contains(status))throw const FormatException('Invalid complaint.');
    final attachments=(raw['attachments'] as List? ?? const []).map((row)=>_Attachment.fromJson(row as Map)).toList();
    final expected=raw['expectedAttachments']??attachments.length;
    if(expected is! int||expected<0||expected>5||attachments.length>expected)throw const FormatException('Invalid complaint attachments.');
    return _Complaint(id:id,body:body,authorRole:role as String,createdAt:raw['createdAt']?.toString()??'',status:status as String,isMine:raw['isMine']==true,canDelete:raw['canDelete']==true,expectedAttachments:expected,attachments:attachments,expiresAt:DateTime.tryParse(raw['expiresAt']?.toString()??''),viewCount:parseComplaintCount(raw['viewCount']));
  }
  String get roleLabel=>authorRole=='staff'?'Staff':'Student';
  String get expiryLabel=>expiresAt==null?'':_campusDateLabel(expiresAt!.toUtc().add(const Duration(hours:5,minutes:30)));
  String get dateLabel{
    final date=DateTime.tryParse(createdAt)?.toLocal();
    if(date==null)return '';
    String two(int n)=>n.toString().padLeft(2,'0');
    return '${two(date.day)}/${two(date.month)}/${date.year}';
  }
}

String _campusDateLabel(DateTime date)=>'${date.day.toString().padLeft(2,"0")}/${date.month.toString().padLeft(2,"0")}/${date.year}';
DateTime _campusToday(){final d=DateTime.now().toUtc().add(const Duration(hours:5,minutes:30));return DateTime(d.year,d.month,d.day);}
DateTime _expiryInstant(DateTime date)=>DateTime.utc(date.year,date.month,date.day,18,29,59,999);

String _message(Object error)=>error.toString().replaceFirst(RegExp(r'^Exception: '),'');
String _sizeLabel(int bytes)=>bytes>=1000000?'${(bytes/1000000).toStringAsFixed(1)} MB':'${(bytes/1024).ceil()} KiB';
Future<List<PlatformFile>> _chooseFiles()=>FilePicker.pickFiles(type:FileType.custom,allowedExtensions:_extensions);
Future<List<Map<String,dynamic>>> _prepare(List<PlatformFile> files,List<int> positions) async {
  if(files.length!=positions.length)throw const FormatException('Choose exactly the remaining number of attachments.');
  if(files.isEmpty)return [];
  final prepared=await EduTrackApi.instance.prepareAttachments(files,entityType:'complaint');
  if(prepared.length!=files.length)throw const FormatException('Could not prepare all the selected files.');
  // Never send the selected file's local name or path. Only neutral position names.
  return [for(var i=0;i<prepared.length;i++) {...prepared[i],'fileName':neutralComplaintAttachmentName(files[i].name,positions[i])}];
}
Future<void> _completeDraft(_Complaint draft,List<Map<String,dynamic>> prepared,void Function(String,double?) report) async {
  if(!draft.isDraft||!draft.isMine)throw StateError('This complaint is not an editable draft.');
  final api=EduTrackApi.instance;
  final errors=await api.uploadAttachments('complaint',draft.id,prepared,onProgress:report);
  if(errors.isNotEmpty)throw StateError('Draft saved privately. Could not finish all attachments. Open your draft to retry the remaining files.');
  report('Publishing complaint...',null);
  final response=await api.request('complaints.publish',payload:{'id':draft.id});
  final published=_Complaint.fromJson(response['complaint'] as Map);
  if(published.id!=draft.id||published.isDraft||published.attachments.length!=draft.expectedAttachments)throw StateError('The server did not confirm publication. Refresh the complaint list.');
}

/// Campus-wide role-only complaint board. Permissions come from the API, not
/// local role labels: admin can moderate; staff and students can post.
class ComplaintBoxScreen extends StatefulWidget {
  final String role;
  const ComplaintBoxScreen({super.key,required this.role});
  @override
  State<ComplaintBoxScreen> createState()=>_ComplaintBoxScreenState();
}
class _ComplaintBoxScreenState extends State<ComplaintBoxScreen>{
  final _complaints=<_Complaint>[],_drafts=<_Complaint>[];
  bool _loading=true,_busy=false,_selecting=false;
  final _selected=<String>{};
  List<_Complaint> get _eligible=>_complaints.where((row)=>row.isMine&&row.canDelete).toList();
  String? _error,_nextCursor,_progressLabel;
  int? _unreadCount;
  double? _progress;
  int _generation=0;
  bool get _canPost=>['staff','student'].contains(widget.role.toLowerCase());
  @override void initState(){super.initState();_reload();}

  Future<void> _reload({bool more=false}) async {
    final cursor=more?_nextCursor:null;
    if(more&&cursor==null)return;
    final generation=++_generation;
    if(mounted)setState((){_loading=true;_error=null;});
    try{
      final response=await EduTrackApi.instance.request('complaints.list',payload:{'limit':50,if(cursor!=null)'cursor':cursor});
      final rows=(response['complaints'] as List? ?? const []).map((row)=>_Complaint.fromJson(row as Map)).where((row)=>row.status=='published').toList();
      final drafts=(response['drafts'] as List? ?? const []).map((row)=>_Complaint.fromJson(row as Map)).where((row)=>(row.isDraft||row.isDeleting)&&row.isMine).toList();
      if(!mounted||generation!=_generation)return;
      setState((){
        if(!more){_complaints.clear();_drafts..clear()..addAll(drafts);_selected.clear();_selecting=false;_unreadCount=parseComplaintCount(response['unreadCount']);}
        final existing=_complaints.map((row)=>row.id).toSet();
        _complaints.addAll(rows.where((row)=>existing.add(row.id)));
        final next=response['nextCursor'];
        _nextCursor=next is String&&next.isNotEmpty&&next!=cursor?next:null;
      });
    }catch(error){if(mounted&&generation==_generation)setState(()=>_error='Could not load complaints: ${_message(error)}');}
    finally{if(mounted&&generation==_generation)setState(()=>_loading=false);}
  }
  void _report(String label,double? progress){if(mounted)setState((){_progressLabel=label;_progress=progress;});}
  Future<void> _compose() async {
    if(_busy||!_canPost)return;
    final request=await showDialog<_ComplaintInput>(context:context,barrierDismissible:false,builder:(_)=>const _ComplaintComposer());
    if(request==null||!mounted)return;
    setState((){_busy=true;_progressLabel='Preparing selected files...';_progress=null;_error=null;});
    try{
      final prepared=await _prepare(request.files,[for(var i=1;i<=request.files.length;i++)i]);
      _report('Creating complaint...',null);
      final result=await EduTrackApi.instance.request('complaints.create',payload:{'body':request.body,'campusVisibleConsent':true,'attachmentCount':prepared.length,'expiresAt':request.expiresAt.toIso8601String()});
      final created=_Complaint.fromJson(result['complaint'] as Map);
      if(!created.isMine||created.expectedAttachments!=prepared.length)throw StateError('Unexpected complaint response.');
      if(prepared.isNotEmpty){await _completeDraft(created,prepared,_report);}
      else if(created.isDraft){throw StateError('Complaint is still a draft. Refresh to review it.');}
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Complaint published to the campus.')));
    }catch(error){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(_message(error))));}
    finally{if(mounted){setState((){_busy=false;_progressLabel=null;_progress=null;});await _reload();}}
  }
  Future<void> _open(_Complaint row) async {
    if(_busy)return;
    final changed=await Navigator.of(context).push<bool>(MaterialPageRoute(builder:(_)=>_ComplaintDetail(complaint:row,canPost:_canPost)));
    if(mounted&&(changed==true||row.status=='published'))await _reload();
  }
  void _toggle(_Complaint row){
    if(_busy||!_selecting||!row.isMine||!row.canDelete||row.status!='published')return;
    setState((){
      if(!_selected.remove(row.id)&&_selected.length<20)_selected.add(row.id);
    });
  }
  Future<void> _deleteSelected() async {
    if(_busy||!_canPost||_selected.isEmpty)return;
    final ids=_eligible.where((row)=>_selected.contains(row.id)).map((row)=>row.id).toList();
    if(ids.isEmpty||ids.length>20)return;
    final controller=TextEditingController();
    final route=DialogRoute<String>(context:context,barrierDismissible:false,builder:(ctx)=>AlertDialog(
      title:Text('Delete ${ids.length} selected complaint(s)?'),
      content:Column(mainAxisSize:MainAxisSize.min,children:[
        const Text('Permanently remove your selected complaints and their attachments?'),
        const SizedBox(height:10),
        TextField(key:const Key('complaint-bulk-password'),controller:controller,obscureText:true,autofocus:true,autocorrect:false,enableSuggestions:false,decoration:const InputDecoration(labelText:'Current password')),
      ]),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
        FilledButton(key:const Key('confirm-bulk-complaint-delete'),onPressed:(){if(controller.text.isNotEmpty)Navigator.pop(ctx,controller.text);},child:const Text('Confirm delete'))],
    ));
    String? password;
    try{password=await Navigator.of(context).push(route);await route.completed;}finally{controller.clear();controller.dispose();}
    if(!mounted||password==null||password.isEmpty)return;
    setState((){_busy=true;_progressLabel='Deleting selected complaints...';_progress=null;});
    try{
      final result=await EduTrackApi.instance.request('complaints.delete',payload:{'ids':ids,'confirmPassword':password});
      if(result['deletedCount']!=ids.length)throw StateError('The server did not confirm every deletion. Refresh and retry remaining items.');
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text('${ids.length} complaint(s) deleted.')));
    }catch(error){
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(_message(error))));
    }finally{
      if(mounted){setState((){_busy=false;_progressLabel=null;_selected.clear();_selecting=false;});await _reload();}
    }
  }
  Widget _row(_Complaint row)=>Card(child:ListTile(
    key:ValueKey('complaint-item-${row.id}'),
    leading:_selecting&&row.status=='published'&&row.isMine&&row.canDelete
      ?Checkbox(key:ValueKey('select-complaint-${row.id}'),value:_selected.contains(row.id),onChanged:_busy||(!_selected.contains(row.id)&&_selected.length>=20)?null:(_)=>_toggle(row))
      :CircleAvatar(child:Icon(row.isDeleting?Icons.delete_outline:row.isDraft?Icons.edit_note:Icons.feedback_outlined)),
    title:Text(row.body,maxLines:2,overflow:TextOverflow.ellipsis),
    subtitle:Text([if(row.isDeleting)'Deletion pending',if(row.isDraft)'Private draft',row.roleLabel,if(row.dateLabel.isNotEmpty)row.dateLabel,if(row.expiryLabel.isNotEmpty)'Expires ${row.expiryLabel}',if(row.attachments.isNotEmpty)'${row.attachments.length} attachment(s)'].join(' • ')),
    trailing:_selecting&&row.status=='published'?null:Row(mainAxisSize:MainAxisSize.min,children:[
      if(row.status=='published'&&row.viewCount!=null)...[const Icon(Icons.visibility_outlined,size:17),const SizedBox(width:3),Text('${row.viewCount}'),const SizedBox(width:8)],
      const Icon(Icons.chevron_right),
    ]),
    onTap:_busy?null:_selecting&&row.status=='published'?(row.isMine&&row.canDelete?()=>_toggle(row):null):()=>_open(row),
  ));
  @override Widget build(BuildContext context)=>PopScope(
    canPop:!_busy,
    child:Scaffold(
      appBar:AppBar(title:const Text('Complaint Box'),actions:[
        if(_canPost&&_eligible.isNotEmpty)IconButton(
          key:const Key('select-complaints'),
          tooltip:_selecting?'Cancel selection':'Select complaints',
          onPressed:_loading||_busy?null:()=>setState((){_selecting=!_selecting;_selected.clear();}),
          icon:Icon(_selecting?Icons.close:Icons.checklist_rounded),
        ),
        IconButton(tooltip:'Refresh complaints',onPressed:_loading||_busy?null:()=>_reload(),icon:const Icon(Icons.refresh)),
      ]),
      floatingActionButtonLocation:FloatingActionButtonLocation.endFloat,
      floatingActionButton:_canPost&&!_selecting?FloatingActionButton(
        key:const Key('new-complaint'),
        tooltip:'Add complaint',
        onPressed:_busy?null:_compose,
        shape:const CircleBorder(),
        child:const Icon(Icons.add_rounded),
      ):null,
      body:SafeArea(child:RefreshIndicator(onRefresh:()=>_busy?Future<void>.value():_reload(),child:ListView(
        physics:const AlwaysScrollableScrollPhysics(),
        padding:EdgeInsets.fromLTRB(16,16,16,_canPost?88:16),
        children:[
          Row(children:[const Text('Campus feed',style:TextStyle(fontWeight:FontWeight.bold,fontSize:20)),if(_canPost&&_unreadCount!=null&&_unreadCount!>0)...[const SizedBox(width:8),Chip(label:Text('$_unreadCount unread'))]]),
          const SizedBox(height:3),
          const Text('Role-only complaints',style:TextStyle(color:Colors.blueGrey,fontSize:13)),
          const SizedBox(height:12),
          if(_selecting)Wrap(spacing:8,runSpacing:4,crossAxisAlignment:WrapCrossAlignment.center,children:[
            Text('${_selected.length}/20 selected'),
            TextButton(key:const Key('select-all-complaints'),onPressed:_busy?null:()=>setState((){_selected..clear()..addAll(_eligible.take(20).map((row)=>row.id));}),child:const Text('Select all mine')),
            FilledButton.icon(key:const Key('delete-selected-complaints'),onPressed:_busy||_selected.isEmpty?null:_deleteSelected,icon:const Icon(Icons.delete_outline),label:const Text('Delete selected')),
          ]),
          if(_progressLabel!=null)...[const SizedBox(height:10),Text(_progressLabel!),LinearProgressIndicator(value:_progress),if(_progress!=null)Text('${(_progress!*100).round()}%')],
          if(_error!=null)...[const SizedBox(height:12),Text(_error!,style:TextStyle(color:Theme.of(context).colorScheme.error)),TextButton(onPressed:_busy||_loading?null:()=>_reload(),child:const Text('Retry'))],
          if(_drafts.isNotEmpty)Card(child:ExpansionTile(
            title:const Text('Your private drafts',style:TextStyle(fontWeight:FontWeight.w600)),
            subtitle:Text('${_drafts.length} private or pending'),
            leading:const Icon(Icons.edit_note),
            children:_drafts.map(_row).toList(),
          )),
          if(_loading)const LinearProgressIndicator(),
          if(!_loading&&_error==null&&_complaints.isEmpty)const Padding(padding:EdgeInsets.symmetric(vertical:28),child:Center(child:Text('No complaints yet.'))),
          ..._complaints.map(_row),
          if(_nextCursor!=null)TextButton(onPressed:_busy||_loading?null:()=>_reload(more:true),child:const Text('Load more complaints')),
        ],
      ))),
    ),
  );
}

class _ComplaintInput{
  final String body;
  final List<PlatformFile> files;
  final DateTime expiresAt;
  const _ComplaintInput(this.body,this.files,this.expiresAt);
}
class _ComplaintComposer extends StatefulWidget{
  const _ComplaintComposer();
  @override State<_ComplaintComposer>createState()=>_ComplaintComposerState();
}
class _ComplaintComposerState extends State<_ComplaintComposer>{
  final _body=TextEditingController();
  final _files=<PlatformFile>[];
  bool _consent=false,_picking=false;
  DateTime? _expiryDate;
  Future<void> _chooseExpiry() async {
    final today=_campusToday();
    final selected=await showDatePicker(context:context,initialDate:_expiryDate??today,firstDate:today,lastDate:DateTime(today.year+5,today.month,today.day),helpText:'Select complaint expiry date');
    if(selected!=null&&mounted)setState(()=>_expiryDate=selected);
  }
  String? _error;
  @override void dispose(){_body.dispose();super.dispose();}
  Future<void> _pick()async{
    if(_picking)return;
    setState(()=>_picking=true);
    try{
      final files=await _chooseFiles();
      if(!mounted)return;
      if(_files.length+files.length>5){setState(()=>_error='Select at most five files.');return;}
      final checked=<PlatformFile>[];
      for(final file in files){
        final length=await file.length();
        if(length==null||length<=0||length>50000000)throw const FormatException('Each attachment must be non-empty and no larger than 50 MB.');
        neutralComplaintAttachmentName(file.name,1);
        checked.add(file);
      }
      if(mounted)setState((){_files.addAll(checked);_error=null;_consent=false;});
    }catch(error){if(mounted)setState(()=>_error=_message(error));}
    finally{if(mounted)setState(()=>_picking=false);}
  }
  @override Widget build(BuildContext context)=>PopScope(
    canPop:!_picking,
    child:AlertDialog(
      title:const Text('New campus complaint'),
      content:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,crossAxisAlignment:CrossAxisAlignment.stretch,children:[
        const Text(_visibilityWarning,style:TextStyle(fontSize:13)),
        const SizedBox(height:12),
        TextField(key:const Key('complaint-body'),controller:_body,enabled:!_picking,onChanged:(_)=>setState(()=>_consent=false),maxLength:3000,minLines:3,maxLines:6,decoration:const InputDecoration(labelText:'Complaint',border:OutlineInputBorder())),
        OutlinedButton.icon(key:const Key('complaint-expiry-date'),onPressed:_picking?null:_chooseExpiry,icon:const Icon(Icons.calendar_today),label:Text(_expiryDate==null?'Choose expiry date':'Expires ${_campusDateLabel(_expiryDate!)} (IST)')),
        const Text('Automatically removed at the end of the selected date (IST).',style:TextStyle(fontSize:12)),
        OutlinedButton.icon(onPressed:_picking||_files.length>=5?null:_pick,icon:const Icon(Icons.attach_file),label:Text(_picking?'Choosing...':'Attach files (up to 5 × 50 MB)')),
        for(var i=0;i<_files.length;i++)ListTile(contentPadding:EdgeInsets.zero,title:Text(_files[i].name,maxLines:1,overflow:TextOverflow.ellipsis),subtitle:Text('Campus name: ${neutralComplaintAttachmentName(_files[i].name,i+1)}'),trailing:IconButton(tooltip:'Remove attachment',onPressed:_picking?null:()=>setState((){_files.removeAt(i);_consent=false;}),icon:const Icon(Icons.close))),
        CheckboxListTile(key:const Key('complaint-consent'),contentPadding:EdgeInsets.zero,value:_consent,onChanged:_picking?null:(value)=>setState(()=>_consent=value==true),title:const Text('I understand the entire campus can view this complaint and its attachments. I have removed identifying and confidential information.'),controlAffinity:ListTileControlAffinity.leading),
        if(_error!=null)Text(_error!,style:TextStyle(color:Theme.of(context).colorScheme.error)),
      ])),
      actions:[
        TextButton(onPressed:_picking?null:()=>Navigator.pop(context),child:const Text('Cancel')),
        FilledButton(key:const Key('publish-complaint'),onPressed:_picking||!_consent||_expiryDate==null||_body.text.trim().isEmpty||_body.text.trim().length>3000?null:()=>Navigator.pop(context,_ComplaintInput(_body.text.trim(),List.of(_files),_expiryInstant(_expiryDate!))),child:const Text('Publish complaint')),
      ],
    ),
  );
}

class _ComplaintDetail extends StatefulWidget{
  final _Complaint complaint;
  final bool canPost;
  const _ComplaintDetail({required this.complaint,required this.canPost});
  @override State<_ComplaintDetail>createState()=>_ComplaintDetailState();
}
class _ComplaintDetailState extends State<_ComplaintDetail>{
  int? _viewCount;
  @override void initState() {
    super.initState();
    _viewCount=widget.complaint.viewCount;
    if(widget.complaint.status=='published') {
      WidgetsBinding.instance.addPostFrameCallback((_) async {
        if(!mounted)return;
        try {
          final response=await EduTrackApi.instance.request('complaints.open',payload:{'id':widget.complaint.id});
          if(mounted&&response['id']==widget.complaint.id)setState(()=>_viewCount=parseComplaintCount(response['viewCount']));
        } catch (_) { if(mounted)setState(()=>_viewCount=null); }
      });
    }
  }
  bool _busy=false;
  String? _label,_error;
  double? _progress;
  void _report(String label,double? value){if(mounted)setState((){_label=label;_progress=value;});}
  Future<void> _delete()async{
    if(_busy||!widget.complaint.canDelete)return;
    final controller=TextEditingController();
    final route=DialogRoute<String>(context:context,barrierDismissible:false,builder:(ctx)=>AlertDialog(
      title:const Text('Remove complaint?'),
      content:Column(mainAxisSize:MainAxisSize.min,children:[
        Text(widget.complaint.isDraft?'Permanently remove this private draft and its attachments?':'Permanently remove this campus complaint and its attachments?'),
        const SizedBox(height:10),
        TextField(key:const Key('complaint-delete-password'),controller:controller,obscureText:true,autofocus:true,autocorrect:false,enableSuggestions:false,decoration:const InputDecoration(labelText:'Current password')),
      ]),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),FilledButton(onPressed:(){if(controller.text.isNotEmpty)Navigator.pop(ctx,controller.text);},child:const Text('Confirm remove'))],
    ));
    String? password;
    try{password=await Navigator.of(context).push(route);await route.completed;}finally{controller.clear();controller.dispose();}
    if(!mounted||password==null||password.isEmpty)return;
    setState((){_busy=true;_label='Removing complaint...';_error=null;});
    try{
      final result=await EduTrackApi.instance.request('complaints.delete',payload:{'ids':[widget.complaint.id],'confirmPassword':password});
      if(result['deletedCount']!=1)throw StateError('The server did not confirm removal.');
      if(mounted)Navigator.pop(context,true);
    }catch(error){if(mounted)setState(()=>_error=_message(error));}
    finally{if(mounted)setState((){_busy=false;_label=null;});}
  }
  Future<void> _resume()async{
    if(_busy||!widget.canPost||!widget.complaint.isMine||!widget.complaint.isDraft)return;
    final missing=missingComplaintPositions(widget.complaint.expectedAttachments,widget.complaint.attachments.map((file)=>file.name));
    final accepted=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
      title:Text(missing.isEmpty?'Publish this draft?':'Resume private draft'),
      content:Text('${missing.isEmpty?"All attachments are ready.":"Select exactly ${missing.length} remaining attachment(s)."}\n\n$_visibilityWarning'),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('I understand'))],
    ));
    if(accepted!=true||!mounted)return;
    setState((){_busy=true;_label='Preparing remaining files...';_error=null;});
    try{
      final picked=missing.isEmpty?<PlatformFile>[]:await _chooseFiles();
      if(picked.isEmpty&&missing.isNotEmpty)return;
      final prepared=await _prepare(picked,missing);
      await _completeDraft(widget.complaint,prepared,_report);
      if(mounted)Navigator.pop(context,true);
    }catch(error){
      if(mounted){
        // Reopen the draft from the refreshed board so positions reflect any
        // attachments successfully committed before a later upload failed.
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(_message(error))));
        Navigator.pop(context,true);
      }
    }finally{if(mounted)setState((){_busy=false;_label=null;_progress=null;});}
  }
  @override Widget build(BuildContext context){
    final row=widget.complaint;
    return PopScope(canPop:!_busy,child:Scaffold(
      appBar:AppBar(title:const Text('Complaint details'),actions:[if(_viewCount!=null)Padding(padding:const EdgeInsets.only(right:16),child:Row(children:[const Icon(Icons.visibility_outlined,size:18),const SizedBox(width:4),Text('$_viewCount')]))]),
      body:SafeArea(child:ListView(padding:const EdgeInsets.all(16),children:[
        Row(children:[const Icon(Icons.person_outline),const SizedBox(width:8),Text(row.roleLabel,style:const TextStyle(fontWeight:FontWeight.bold,fontSize:17)),const Spacer(),Text(row.dateLabel)]),
        if(row.expiryLabel.isNotEmpty)Text('Expires ${row.expiryLabel} (IST)'),
        if(row.isDeleting)const Padding(padding:EdgeInsets.only(top:12),child:Text('Removal pending. Confirm removal again to finish cleanup.',style:TextStyle(fontWeight:FontWeight.bold))),
        if(row.isDraft)const Padding(padding:EdgeInsets.only(top:12),child:Text('Private draft — not visible on campus until published.',style:TextStyle(fontWeight:FontWeight.bold))),
        const SizedBox(height:16),
        SelectableText(row.body,style:const TextStyle(fontSize:16)),
        const SizedBox(height:20),
        const Text('Attachments',style:TextStyle(fontWeight:FontWeight.bold)),
        if(row.attachments.isEmpty)const Text('No attachments.'),
        for(final file in row.attachments)Card(child:ListTile(
          leading:Icon(file.mimeType.startsWith('image/')?Icons.image_outlined:Icons.attach_file),
          title:Text(file.name),subtitle:Text(_sizeLabel(file.size)),trailing:const Icon(Icons.visibility_outlined),
          onTap:_busy||row.isDeleting?null:()=>Navigator.of(context).push(MaterialPageRoute(builder:(_)=>MaterialPreviewPage(attachmentId:file.id,fileName:file.name))),
        )),
        if(row.isDraft&&row.isMine&&widget.canPost)FilledButton.icon(onPressed:_busy?null:_resume,icon:const Icon(Icons.publish),label:const Text('Resume / publish draft')),
        if(row.canDelete)OutlinedButton.icon(key:const Key('remove-complaint'),onPressed:_busy?null:_delete,icon:const Icon(Icons.delete_outline),label:const Text('Remove complaint')),
        if(_label!=null)...[const SizedBox(height:10),Text(_label!),LinearProgressIndicator(value:_progress)],
        if(_error!=null)Text(_error!,style:TextStyle(color:Theme.of(context).colorScheme.error)),
      ])),
    ));
  }
}
