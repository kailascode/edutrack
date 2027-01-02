import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'edutrack_api.dart';
import 'student_ai_attachments.dart';

const _pdfChannel = MethodChannel('edutrack.material_preview');

enum MaterialPreviewKind { pdf, image, text, office, unsupported }

String _suffix(String name) => name.toLowerCase().split('.').last;
bool _matches(Uint8List bytes, int offset, List<int> values) =>
    bytes.length >= offset + values.length &&
    List.generate(values.length, (i) => bytes[offset + i] == values[i]).every((same) => same);
bool _ascii(Uint8List bytes, int offset, String value) =>
    _matches(bytes, offset, value.codeUnits);

bool supportsMaterialPreview(String name) =>
    const ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'txt', 'docx', 'xlsx'].contains(_suffix(name));

MaterialPreviewKind classifyMaterialPreview(String name, Uint8List bytes) {
  final ext = _suffix(name);
  final kind = switch (ext) {
    'pdf' when _ascii(bytes, 0, '%PDF-') => MaterialPreviewKind.pdf,
    'png' when _matches(bytes, 0, [137,80,78,71,13,10,26,10]) => MaterialPreviewKind.image,
    'jpg' || 'jpeg' when _matches(bytes,0,[255,216,255]) => MaterialPreviewKind.image,
    'gif' when _ascii(bytes,0,'GIF87a') || _ascii(bytes,0,'GIF89a') => MaterialPreviewKind.image,
    'webp' when _ascii(bytes,0,'RIFF') && _ascii(bytes,8,'WEBP') => MaterialPreviewKind.image,
    'txt' when bytes.isNotEmpty && bytes.length<=1024*1024 => MaterialPreviewKind.text,
    'docx' || 'xlsx' when _matches(bytes,0,[80,75,3,4]) => MaterialPreviewKind.office,
    _ => MaterialPreviewKind.unsupported,
  };
  return kind;
}

/// Choose an attachment if a material contains several files, then open the
/// authenticated, in-app preview. No file is written to user-visible storage
/// unless the user explicitly presses Download.
Future<void> previewStudyMaterial(BuildContext context, dynamic rawAttachments) async {
  final attachments = rawAttachments is List
      ? rawAttachments.whereType<Map>().map((row)=>Map<String,dynamic>.from(row)).where((row)=>row[r'$id'] is String && (row[r'$id'] as String).isNotEmpty).toList()
      : <Map<String,dynamic>>[];
  if (attachments.isEmpty) {
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('No files are attached.')));
    return;
  }
  Map<String,dynamic>? selected=attachments.first;
  if (attachments.length>1) {
    selected=await showDialog<Map<String,dynamic>>(
      context:context,
      builder:(ctx)=>SimpleDialog(
        title:const Text('Choose file to view'),
        children:attachments.map((row)=>SimpleDialogOption(
          onPressed:()=>Navigator.pop(ctx,row),
          child:Text(row['file_name']?.toString()??'Attachment'),
        )).toList(),
      ),
    );
  }
  if(selected==null || !context.mounted)return;
  final file=selected;
  await Navigator.of(context,rootNavigator:true).push(MaterialPageRoute<void>(
    builder:(_)=>MaterialPreviewPage(attachmentId:file[r'$id'] as String,fileName:file['file_name']?.toString()??'Attachment',recordMaterialOpen:true),
  ));
}

class MaterialPreviewPage extends StatefulWidget {
  final String attachmentId,fileName;
  final bool recordMaterialOpen;
  const MaterialPreviewPage({super.key, required this.attachmentId, required this.fileName, this.recordMaterialOpen=false});
  @override
  State<MaterialPreviewPage> createState()=>_MaterialPreviewPageState();
}

class _MaterialPreviewPageState extends State<MaterialPreviewPage> {
  PrivateAttachment? _attachment;
  MaterialPreviewKind _kind=MaterialPreviewKind.unsupported;
  bool _loading=true,_rendering=false,_saving=false,_partial=false;
  String? _error,_text,_session;
  Uint8List? _pageImage;
  int _page=0,_pageCount=0;
  double? _progress;

  @override
  void initState(){super.initState();_load();}

  Future<void> _closePdf(String session) async {
    try{await _pdfChannel.invokeMethod<void>('closePdf',{'session':session});}catch(_){}
  }

  Future<void> _load() async {
    if(!supportsMaterialPreview(widget.fileName)){
      if(mounted)setState(()=>_loading=false);
      return;
    }
    try{
      final attachment=await EduTrackApi.instance.fetchAttachment(widget.attachmentId,recordMaterialOpen:widget.recordMaterialOpen,onProgress:(value){
        if(mounted)setState(()=>_progress=value);
      });
      if(!mounted)return;
      final kind=classifyMaterialPreview(attachment.fileName,attachment.bytes);
      String? text;
      bool partial=false;
      if(kind==MaterialPreviewKind.text){
        text=utf8.decode(attachment.bytes);
      } else if(kind==MaterialPreviewKind.office){
        // Extract a text-only preview locally: the AI parser does not contact
        // any model/provider and cannot execute macros or embedded content.
        final extracted=await prepareStudyAttachment(name:attachment.fileName,length:attachment.bytes.length,localPath:'',readBytes:() async =>attachment.bytes);
        text=extracted.content;partial=extracted.partial;
      }
      if(!mounted)return;
      _attachment=attachment;
      _kind=kind;
      if(kind==MaterialPreviewKind.pdf){
        final opened=await _pdfChannel.invokeMapMethod<String,dynamic>('openPdf',{'bytes':attachment.bytes});
        final session=opened?['session'];
        if(session is! String || session.isEmpty)throw Exception('Cannot open PDF.');
        if(!mounted){await _closePdf(session);return;}
        _session=session;
        final count=opened?['pageCount'];
        if(count is! int || count<1)throw Exception('Cannot read PDF pages.');
        _pageCount=count;
        await _render(0);
      }
      if(mounted)setState((){_text=text;_partial=partial;_loading=false;});
    }catch(e){
      if(mounted)setState((){_loading=false;_error='Preview unavailable. Download the original instead. ('+e.toString().replaceFirst('Exception: ','')+')';});
    }
  }

  Future<void> _render(int page) async {
    final session=_session;
    if(session==null||page<0||page>=_pageCount||_rendering)return;
    setState(()=>_rendering=true);
    try{
      final image=await _pdfChannel.invokeMethod<Uint8List>('renderPdfPage',{'session':session,'page':page});
      if(image==null||image.isEmpty)throw Exception('Empty PDF page.');
      if(mounted)setState((){_page=page;_pageImage=image;_error=null;});
    }catch(_){
      if(mounted)setState(()=>_error='Could not render this PDF page. Download the original instead.');
    }finally{if(mounted)setState(()=>_rendering=false);}
  }

  Future<void> _download() async {
    if(_saving)return;
    setState(()=>_saving=true);
    try{
      final attachment=_attachment;
      if(attachment!=null)await EduTrackApi.instance.saveAttachment(attachment);
      else await EduTrackApi.instance.downloadAttachment(widget.attachmentId,recordMaterialOpen:widget.recordMaterialOpen);
    }catch(e){
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text('Download failed: $e')));
    }finally{if(mounted)setState(()=>_saving=false);}
  }

  @override
  void dispose(){
    final session=_session;
    if(session!=null)unawaited(_closePdf(session));
    super.dispose();
  }

  Widget _content(){
    if(_loading)return Center(child:Column(mainAxisSize:MainAxisSize.min,children:[
      const Text('Loading private attachment...'),const SizedBox(height:12),
      SizedBox(width:200,child:LinearProgressIndicator(value:_progress)),
      if(_progress!=null)Text('${(_progress!*100).round()}%'),
    ]));
    if(_error!=null)return Center(child:Padding(padding:const EdgeInsets.all(20),child:Text(_error!,textAlign:TextAlign.center)));
    if(_kind==MaterialPreviewKind.unsupported)return const Center(child:Padding(padding:EdgeInsets.all(20),child:Text('Preview is not supported for this format. You can still download the original.',textAlign:TextAlign.center)));
    if(_kind==MaterialPreviewKind.text || _kind==MaterialPreviewKind.office)return ListView(padding:const EdgeInsets.all(16),children:[
      if(_kind==MaterialPreviewKind.office)Text('Text-only preview${_partial?" (excerpt)":""}. Formatting, images and layout are not displayed.',style:const TextStyle(color:Colors.blueGrey)),
      if(_kind==MaterialPreviewKind.office)const SizedBox(height:12),
      SelectableText(_text??''),
    ]);
    if(_kind==MaterialPreviewKind.image)return Center(child:InteractiveViewer(
      minScale:0.5,maxScale:5,child:Image.memory(_attachment!.bytes,fit:BoxFit.contain,cacheWidth:1600,errorBuilder:(_,_,_)=>const Text('This image cannot be previewed. Download the original instead.')),
    ));
    return Column(children:[
      Row(mainAxisAlignment:MainAxisAlignment.spaceEvenly,children:[
        IconButton(tooltip:'Previous page',icon:const Icon(Icons.chevron_left),onPressed:_rendering||_page==0?null:()=>_render(_page-1)),
        Text('Page ${_page+1} of $_pageCount'),
        IconButton(tooltip:'Next page',icon:const Icon(Icons.chevron_right),onPressed:_rendering||_page>=_pageCount-1?null:()=>_render(_page+1)),
      ]),
      if(_rendering)const LinearProgressIndicator(),
      Expanded(child:Center(child:_pageImage==null?const Text('Rendering PDF...'):InteractiveViewer(minScale:0.5,maxScale:5,child:Image.memory(_pageImage!,fit:BoxFit.contain)))),
    ]);
  }
  @override
  Widget build(BuildContext context)=>Scaffold(
    appBar:AppBar(title:const Text('Material preview')),
    body:SafeArea(child:Column(children:[
      Padding(padding:const EdgeInsets.all(12),child:Text(widget.fileName,textAlign:TextAlign.center,style:const TextStyle(fontWeight:FontWeight.bold))),
      Expanded(child:_content()),
      Padding(padding:const EdgeInsets.all(12),child:SizedBox(width:double.infinity,child:FilledButton.icon(
        onPressed:_loading||_saving?null:_download,icon:const Icon(Icons.download),label:Text(_saving?'Downloading...':'Download original'),
      ))),
    ])),
  );
}
