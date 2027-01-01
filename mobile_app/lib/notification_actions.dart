import 'package:flutter/material.dart';
import 'edutrack_api.dart';

/// Only removes a personal inbox selection after a fresh server-verified
/// password; never modifies a notice, assignment, or other user's inbox.
Future<bool> deletePersonalNotifications(BuildContext context,List<String> ids) async {
  final selection=ids.toSet().toList();
  if(selection.isEmpty || selection.length>100 || selection.any((id)=>id.trim().isEmpty)){
    throw StateError('Select between 1 and 100 synced notifications.');
  }
  final controller=TextEditingController();
  final route=DialogRoute<String>(context:context,builder:(ctx)=>AlertDialog(
    title:const Text('Delete Notifications'),
    content:Column(mainAxisSize:MainAxisSize.min,children:[
      Text('Permanently delete ${selection.length} selected notification(s) from your own inbox?'),
      const SizedBox(height:12),
      TextField(controller:controller,obscureText:true,autofocus:true,decoration:const InputDecoration(labelText:'Current Password')),
    ]),
    actions:[
      TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
      FilledButton(onPressed:(){if(controller.text.isNotEmpty)Navigator.pop(ctx,controller.text);},child:const Text('Confirm Delete')),
    ],
  ));
  final password=await Navigator.of(context).push(route);
  await route.completed;controller.dispose();
  if(password==null || !context.mounted)return false;
  final result=await EduTrackApi.instance.request('notifications.delete',payload:{'ids':selection,'confirmPassword':password});
  if(result['deletedCount']!=selection.length)throw StateError('The server did not confirm the entire selection.');
  return true;
}

Future<bool> changeStudentContentVisibility(BuildContext context,String entityType,List<String> ids,bool hidden) async {
  final selection=ids.toSet().toList();
  if(selection.isEmpty || selection.length>100 || selection.any((id)=>id.trim().isEmpty))throw StateError('Select between 1 and 100 items.');
  final controller=TextEditingController();
  final route=DialogRoute<String>(context:context,builder:(ctx)=>AlertDialog(
    title:Text(hidden?'Remove from My List':'Restore to My List'),
    content:Column(mainAxisSize:MainAxisSize.min,children:[
      Text(hidden?'Remove ${selection.length} selected item(s) from your own list? This leaves all staff records and assignment deadlines unchanged.':'Restore ${selection.length} selected item(s) to your own list?'),
      const SizedBox(height:12),
      TextField(controller:controller,obscureText:true,autofocus:true,decoration:const InputDecoration(labelText:'Current Password')),
    ]),
    actions:[
      TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('Cancel')),
      FilledButton(onPressed:(){if(controller.text.isNotEmpty)Navigator.pop(ctx,controller.text);},child:Text(hidden?'Confirm Remove':'Confirm Restore')),
    ],
  ));
  final password=await Navigator.of(context).push(route);await route.completed;controller.dispose();
  if(password==null||!context.mounted)return false;
  final result=await EduTrackApi.instance.request('student.content.visibility',payload:{'entityType':entityType,'ids':selection,'hidden':hidden,'confirmPassword':password});
  final returned=result['ids'];
  if(result['updatedCount']!=selection.length||result['entityType']!=entityType||result['hidden']!=hidden||returned is! List||!selection.every(returned.contains))throw StateError('Server did not confirm the entire selection.');
  return true;
}

/// Read only the fetched, unread inbox records. Failed requests remain unread.
Future<List<Map<String,dynamic>>> readVisibleNotifications(List<Map<String,dynamic>> rows) async {
  return Future.wait(rows.map((row) async {
    final id=row[r'$id'];
    if(row['is_read']!=false||id is! String||id.isEmpty)return row;
    try {
      final result=await EduTrackApi.instance.request('notifications.markRead',payload:{'id':id});
      final confirmed=result['notification'];
      if(confirmed is Map&&confirmed[r'$id']==id&&confirmed['is_read']==true)return {...row,'is_read':true};
    }catch(_){ /* Retry on next open. */ }
    return row;
  }));
}
