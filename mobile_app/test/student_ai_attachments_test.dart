import 'dart:convert';
import 'dart:typed_data';
import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_app/student_ai_attachments.dart';

Uint8List zip(Map<String,String> entries) {
 final archive=Archive();
 entries.forEach((name,xml){final bytes=utf8.encode(xml);archive.addFile(ArchiveFile(name,bytes.length,bytes));});
 return Uint8List.fromList(ZipEncoder().encode(archive)!);
}
void main(){
 test('DOCX extracts body text, excludes deleted text and metadata',(){
  final payload=parseOfficeStudyFile(('docx',zip({
   'word/document.xml':'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Public lesson</w:t></w:r><w:del><w:r><w:t>Hidden private revision</w:t></w:r></w:del></w:p></w:body></w:document>',
   'docProps/core.xml':'<author>Private author</author>'
  })));
  expect(payload.payload,{'mimeType':'text/plain','text':'Public lesson'});
 });
 test('XLSX reads first visible sheet, no hidden sheet or metadata',(){
  final payload=parseOfficeStudyFile(('xlsx',zip({
   'xl/workbook.xml':'<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet state="hidden" r:id="rId1"/><sheet r:id="rId2"/></sheets></workbook>',
   'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
   'xl/sharedStrings.xml':'<sst><si><t>Binary trees</t></si><si><t>private hidden</t></si></sst>',
   'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row><c t="s"><v>1</v></c></row></sheetData></worksheet>',
   'xl/worksheets/sheet2.xml':'<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c></row><row hidden="1"><c t="s"><v>1</v></c></row></sheetData></worksheet>'
  })));
  expect(payload.content,'Binary trees | 42');
  expect(payload.partial,isTrue);
 });
 test('invalid ZIP, encrypted/unsafe XML, oversized input rejected',(){
  expect(()=>parseOfficeStudyFile(('docx',Uint8List(128))),throwsFormatException);
  expect(()=>parseOfficeStudyFile(('docx',zip({'word/document.xml':'<!DOCTYPE root [ <!ENTITY x SYSTEM "file:///private"> ]><root>&x;</root>'}))),throwsFormatException);
  expect(studyExcerpt(['a'*13000]).content.length,12000);
  expect(studyExcerpt(['a'*13000]).partial,isTrue);
 });
 test('50 MB source cap is checked before reading',() async{
  await expectLater(prepareStudyAttachment(name:'test.jpg',length:50000001,localPath:'',readBytes:() async=>throw StateError('Must not read')),throwsFormatException);
 });
}
