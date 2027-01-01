import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:xml/xml.dart';

const aiMaxSourceBytes = 50000000;
const aiMaxImageBytes = 512 * 1024;
const aiMaxExcerptChars = 12000;
const _xmlLimit = 8 * 1024 * 1024;
const _zipLimit = 128 * 1024 * 1024;

class StudyAttachment {
  final String mimeType;
  final String content;
  final bool partial;
  const StudyAttachment(this.mimeType, this.content, {this.partial = false});
  bool get isImage => mimeType == 'image/png';
  Map<String, String> get payload => {
    'mimeType': mimeType,
    if (isImage) 'data': content else 'text': content,
  };
}

Never _invalid(String text) => throw FormatException(text);
StudyAttachment studyExcerpt(List<String> lines, {bool partial = false}) {
  final text = lines.join('\n').replaceAll(RegExp(r'[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]'), '').trim();
  if (text.isEmpty) _invalid('No readable text found. For a scanned PDF, attach an image of a study page instead.');
  return StudyAttachment('text/plain', text.substring(0, math.min(text.length, aiMaxExcerptChars)), partial: partial || text.length > aiMaxExcerptChars);
}

class _OfficeEntry {
  final int start, compressed, size, method;
  const _OfficeEntry(this.start, this.compressed, this.size, this.method);
}

class _BoundedSink implements Sink<List<int>> {
  final int limit;
  final builder = BytesBuilder(copy: false);
  _BoundedSink(this.limit);
  @override void add(List<int> data) { if (builder.length + data.length > limit) _invalid('Office entry exceeds its safe decompression limit.'); builder.add(data); }
  @override void close() {}
}
class _OfficeArchive {
  final Uint8List bytes;
  final _entries = <String, _OfficeEntry>{};
  _OfficeArchive(this.bytes) {
    final view = ByteData.sublistView(bytes);
    int u16(int p) => view.getUint16(p, Endian.little);
    int u32(int p) => view.getUint32(p, Endian.little);
    if (bytes.length < 22 || u32(0) != 0x04034b50) _invalid('Invalid Office document.');
    final minimum = math.max(0, bytes.length - 65557);
    var end = bytes.length - 22;
    while (end >= minimum && (u32(end) != 0x06054b50 || end + 22 + u16(end + 20) != bytes.length)) { end--; }
    if (end < minimum || u16(end + 4) != 0 || u16(end + 6) != 0 || u16(end + 8) != u16(end + 10)) _invalid('Unsupported Office archive.');
    final n = u16(end + 10), start = u32(end + 16), size = u32(end + 12);
    if (n == 0 || n > 4096 || start + size != end) _invalid('Office archive is too complex.');
    var p = start, total = 0;
    for (var i = 0; i < n; i++) {
      if (p + 46 > end || u32(p) != 0x02014b50) _invalid('Invalid Office archive.');
      final flag = u16(p + 8), method = u16(p + 10), comp = u32(p + 20), length = u32(p + 24), nameLen = u16(p + 28);
      final next = p + 46 + nameLen + u16(p + 30) + u16(p + 32), local = u32(p + 42);
      if (nameLen == 0 || next > end || flag & 1 != 0 || ![0, 8].contains(method) || local + 30 > start || u32(local) != 0x04034b50) _invalid('Invalid or encrypted Office archive.');
      final name = utf8.decode(bytes.sublist(p + 46, p + 46 + nameLen));
      final localNameLen = u16(local + 26), dataStart = local + 30 + localNameLen + u16(local + 28);
      if (dataStart > start || local + 30 + localNameLen > start) _invalid('Invalid Office archive.');
      final localName = utf8.decode(bytes.sublist(local + 30, local + 30 + localNameLen));
      if (_entries.containsKey(name) || localName != name || u16(local + 8) != method || u16(local + 6) != flag || dataStart + comp > start || name.contains('\\') || name.startsWith('/') || name.split('/').contains('..') || (method == 0 && comp != length)) _invalid('Invalid Office archive.');
      total += length;
      if (total > _zipLimit) _invalid('The document expands beyond the safe local processing limit.');
      _entries[name] = _OfficeEntry(dataStart,comp,length,method); p = next;
    }
    if (p != end) _invalid('Invalid Office archive.');
  }
  XmlDocument? xml(String path, {bool optional = false}) {
    final entry = _entries[path];
    if (entry == null) { if (optional) return null; _invalid('Document data is missing.'); }
    if (entry.size > _xmlLimit) _invalid('Office text is too large to process safely.');
    final input = Uint8List.sublistView(bytes, entry.start, entry.start + entry.compressed);
    final Uint8List data;
    if(entry.method == 0) { data = input; }
    else {
      final sink = _BoundedSink(entry.size);
      final decoder = ZLibDecoder(raw:true).startChunkedConversion(sink);
      for (var i=0; i<input.length; i+=64*1024) { decoder.add(Uint8List.sublistView(input,i,math.min(i+64*1024,input.length))); }
      decoder.close();
      data = sink.builder.takeBytes();
    }
    if (data.length != entry.size) _invalid('Invalid Office entry length.');
    final str = utf8.decode(data);
    if (RegExp(r'<!\s*(?:DOCTYPE|ENTITY)\b',caseSensitive:false).hasMatch(str)) _invalid('Unsafe Office XML.');
    return XmlDocument.parse(str);
  }
}
Iterable<XmlElement> _elements(XmlNode node,String local) => node.descendants.whereType<XmlElement>().where((e)=>e.name.local==local);
bool _ancestor(XmlNode node,bool Function(XmlElement) predicate) {
  for(XmlNode? p=node.parent;p!=null;p=p.parent){if(p is XmlElement && predicate(p))return true;}
  return false;
}
StudyAttachment _docx(Uint8List bytes) {
  final doc = _OfficeArchive(bytes).xml('word/document.xml')!;
  final lines = <String>[];
  var count=0;
  for(final p in _elements(doc,'p')){
    if(_ancestor(p,(x)=>['del','moveFrom'].contains(x.name.local)))continue;
    final line=_elements(p,'t').where((t)=>!_ancestor(t,(x)=>['del','moveFrom'].contains(x.name.local) || (x.name.local=='r' && x.childElements.any((c)=>c.name.local=='rPr' && _elements(c,'vanish').isNotEmpty)))).map((t)=>t.innerText).join();
    if(line.trim().isNotEmpty){lines.add(line);count+=line.length+1;}
    if(count>aiMaxExcerptChars)return studyExcerpt(lines,partial:true);
  }
  return studyExcerpt(lines);
}
StudyAttachment _xlsx(Uint8List bytes) {
  final archive=_OfficeArchive(bytes);
  final book=archive.xml('xl/workbook.xml')!, rel=archive.xml('xl/_rels/workbook.xml.rels')!;
  final sheets=_elements(book,'sheet').toList();
  final visible=sheets.where((s)=>s.getAttribute('state')==null || s.getAttribute('state')=='visible');
  if(visible.isEmpty)_invalid('No visible Excel worksheet found.');
  final ids=visible.first.attributes.where((a)=>a.name.local=='id');
  if(ids.isEmpty)_invalid('Invalid Excel worksheet.');
  final relations=_elements(rel,'Relationship').where((r)=>r.getAttribute('Id')==ids.first.value && (r.getAttribute('Type')??'').endsWith('/worksheet') && r.getAttribute('TargetMode')!='External');
  if(relations.isEmpty)_invalid('Invalid Excel worksheet relationship.');
  final target=relations.first.getAttribute('Target')??'';
  final path=target.startsWith('/')?target.substring(1):'xl/$target';
  if(!RegExp(r'^xl/worksheets/[\w.-]+\.xml$',caseSensitive:false).hasMatch(path))_invalid('Unsupported Excel worksheet.');
  final shared=archive.xml('xl/sharedStrings.xml',optional:true);
  final values=shared==null?<String>[]:_elements(shared,'si').map((x)=>_elements(x,'t').map((t)=>t.innerText).join()).toList();
  final rows=_elements(archive.xml(path)!,'row').toList();
  final lines=<String>[];var count=0,partial=sheets.length>1||rows.length>200;
  for(final row in rows.take(200)){
    if(['1','true'].contains(row.getAttribute('hidden')))continue;
    final cells=_elements(row,'c').toList();if(cells.length>32)partial=true;
    final line=cells.take(32).map((cell){
      final ref=cell.getAttribute('r');
      if(ref!=null&&!RegExp(r'^[A-Z]{1,3}\d{1,7}$').hasMatch(ref))return '';
      final type=cell.getAttribute('t'),v=_elements(cell,'v');
      final val=v.isEmpty?'':v.first.innerText;
      if(type=='s'){final at=int.tryParse(val);return at!=null && at>=0 && at<values.length?values[at]:'';}
      if(type=='inlineStr')return _elements(cell,'t').map((t)=>t.innerText).join();
      return val;
    }).join(' | ');
    if(line.replaceAll(RegExp(r'[|\s]'),'').isNotEmpty){lines.add(line);count+=line.length+1;}
    if(count>aiMaxExcerptChars)return studyExcerpt(lines,partial:true);
  }
  return studyExcerpt(lines,partial:partial);
}

StudyAttachment parseOfficeStudyFile((String,Uint8List) input) => input.$1=='docx'?_docx(input.$2):_xlsx(input.$2);

Future<StudyAttachment> _pdf(String path,int expectedSize) async {
  if(path.isEmpty || path.startsWith('http:') || path.startsWith('https:'))_invalid('Choose a PDF stored on this device.');
  final file=File(path);
  if(!await file.exists() || await file.length()!=expectedSize)_invalid('Selected file changed.');
  final result=await const MethodChannel('edutrack.study_attachment').invokeMapMethod<String,dynamic>('extractPdfExcerpt',{'path':path,'length':expectedSize});
  if(result==null || result['text'] is! String)_invalid('Could not extract PDF text locally.');
  return studyExcerpt([result['text'] as String],partial:result['partial']==true);
}
Uint8List _stripPng(Uint8List bytes){
  if(bytes.length<45 || bytes.length>aiMaxImageBytes)_invalid('Could not compress the image within the secure AI limit.');
  final output=BytesBuilder(copy:false)..add(bytes.sublist(0,8));
  final view=ByteData.sublistView(bytes);var ended=false;
  for(var p=8;p+12<=bytes.length;){
    final end=p+12+view.getUint32(p),type=String.fromCharCodes(bytes.sublist(p+4,p+8));
    if(end>bytes.length)_invalid('Invalid prepared image.');
    if(['IHDR','PLTE','IDAT','IEND','tRNS'].contains(type))output.add(bytes.sublist(p,end));
    if(type=='IEND'){ended=end==bytes.length;break;}p=end;
  }
  if(!ended)_invalid('Invalid prepared image.');
  return output.takeBytes();
}
Future<StudyAttachment> _image(Uint8List bytes,String ext) async {
  final valid=ext=='png'?bytes.length>=8 && listEquals(bytes.sublist(0,8),[137,80,78,71,13,10,26,10]):ext=='webp'?bytes.length>=12 && String.fromCharCodes(bytes.sublist(0,4))=='RIFF' && String.fromCharCodes(bytes.sublist(8,12))=='WEBP':bytes.length>=2&&bytes[0]==255&&bytes[1]==216;
  if(!valid)_invalid('Unsupported or invalid image.');
  final buffer=await ui.ImmutableBuffer.fromUint8List(bytes);
  ui.ImageDescriptor? descriptor;
  try{
    descriptor=await ui.ImageDescriptor.encoded(buffer);
    final w=descriptor.width,h=descriptor.height;
    if(w<=0||h<=0||w*h>40000000)_invalid('Image resolution exceeds the safe local processing limit.');
    for(final max in [1600,1200,900,640,480,320]){
      final factor=math.min(1.0,max/math.max(w,h)); final width=math.max(1,(w*factor).round()),height=math.max(1,(h*factor).round());
      final codec=await descriptor.instantiateCodec(targetWidth:width,targetHeight:height);
      try{
        final frame=await codec.getNextFrame();
        try{
          final encoded=await frame.image.toByteData(format:ui.ImageByteFormat.png);
          if(encoded!=null && encoded.lengthInBytes<=aiMaxImageBytes){
            final png=_stripPng(encoded.buffer.asUint8List(encoded.offsetInBytes,encoded.lengthInBytes));
            return StudyAttachment('image/png',base64Encode(png),partial:width!=w||height!=h);
          }
        }finally{frame.image.dispose();}
      }finally{codec.dispose();}
    }
    _invalid('Could not compress the image within the secure AI limit.');
  }finally{descriptor?.dispose();buffer.dispose();}
}
Future<StudyAttachment> prepareStudyAttachment({required String name,required int length,required String localPath,required Future<Uint8List> Function() readBytes}) async {
  if(length<=0||length>aiMaxSourceBytes)_invalid('Choose a non-empty study attachment up to 50 MB.');
  final ext=name.split('.').last.toLowerCase();
  if(!['png','jpg','jpeg','webp','pdf','docx','xlsx'].contains(ext))_invalid('Choose PNG, JPEG, WebP, PDF, DOCX or XLSX. Convert older Word/Excel files first.');
  if(ext=='pdf')return _pdf(localPath,length);
  final bytes=await readBytes();
  if(bytes.length!=length||bytes.length>aiMaxSourceBytes)_invalid('Selected file changed.');
  if(ext=='docx'||ext=='xlsx')return compute(parseOfficeStudyFile,(ext,bytes));
  return _image(bytes,ext);
}
