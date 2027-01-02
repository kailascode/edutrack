import 'dart:async';
import 'package:appwrite/appwrite.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Android-only, explicit opt-in to verified FCM push. Registration occurs
/// with the current Appwrite session; local native binding never stores credentials.
class PhonePushController with WidgetsBindingObserver {
  PhonePushController(this.client,{required this.request}) {
    if (available) WidgetsBinding.instance.addObserver(this);
  }
  final Client client;
  final Future<Map<String,dynamic>> Function(String,Map<String,dynamic>) request;
  static const _feature = bool.fromEnvironment('EDUTRACK_PHONE_PUSH');
  static bool get available => _feature && !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
  static const _channel = MethodChannel('edutrack.phone_push');
  final enabled = ValueNotifier<bool>(false);
  final busy = ValueNotifier<bool>(false);
  String? _userId, _deviceId;
  int _generation = 0;

  /// Only call with a verified profile from the authenticated API.
  Future<void> bind(Map<String,dynamic> profile) async {
    if (!available) return;
    final id = profile['authUserId'];
    if (id is! String || id.isEmpty || profile['isActive'] != true ||
        profile['mustChangePassword'] != false ||
        !['staff','student'].contains(profile['role'])) {
      await reset();
      return;
    }
    if (_userId == id) return;
    _userId = id;
    final generation = ++_generation;
    try {
      final saved = await _channel.invokeMapMethod<String,dynamic>('read');
      if (_generation != generation) return;
      _deviceId=saved?['deviceId'] as String?;
      if (saved?['account'] == id && _deviceId!=null) {
        await _enable(id,generation);
      } else {
        await _channel.invokeMethod<void>('clear');
      }
    } catch (_) {
      enabled.value = false;
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if(state==AppLifecycleState.resumed && enabled.value && !busy.value && _userId!=null){
      unawaited(_enable(_userId!,++_generation));
    }
  }

  Future<bool> setEnabled(bool value) async {
    if (!available || _userId == null || busy.value) return false;
    if (!value) {
      await _disable(keepUser:true);
      return true;
    }
    return _enable(_userId!,++_generation);
  }

  Future<bool> _enable(String id, int generation) async {
    if (busy.value || _userId != id || generation != _generation) return false;
    busy.value = true;
    final account = Account(client);
    final device=_deviceId;
    if(device==null){busy.value=false;return false;}
    var registered=false;
    try {
      final actual = await account.get().timeout(const Duration(seconds:6));
      if (actual.$id != id || generation != _generation) return false;
      final token = await _channel.invokeMethod<String>('token').timeout(const Duration(seconds:30));
      if(token==null||token.isEmpty||generation!=_generation||_userId!=id) return false;
      final reply=await request('phonePush.register',{'deviceId':device,'token':token});
      if(reply['registered']!=true) throw StateError('Registration unavailable');
      registered=true;
      if (generation != _generation || _userId != id) throw StateError('Account changed');
      await _channel.invokeMethod<void>('save',{'account':id});
      if (generation != _generation || _userId != id) throw StateError('Account changed');
      enabled.value = true;
      return true;
    } catch (_) {
      // A changed session must not issue requests on behalf of the new account.
      if(registered&&generation==_generation&&_userId==id){
        try{await request('phonePush.unregister',{'deviceId':device});}catch(_){}
      }
      if(generation == _generation){
        enabled.value=false;
        try{await _channel.invokeMethod<void>('clear');}catch(_){}
      }
      return false;
    } finally {
      busy.value = false;
    }
  }

  Future<void> _disable({required bool keepUser}) async {
    if (!available) return;
    ++_generation;
    final device=_deviceId;
    if(!keepUser)_deviceId=null;
    enabled.value=false;
    if (!keepUser) _userId = null;
    // Invalidate native account binding first, even when offline.
    try { await _channel.invokeMethod<void>('clear'); } catch (_) {}
    if(device!=null){try {await request('phonePush.unregister',{'deviceId':device}).timeout(const Duration(seconds:5));}catch(_){}}
  }

  Future<void> reset() => _disable(keepUser:false);
}

class PhonePushSetting extends StatelessWidget {
  const PhonePushSetting({super.key,required this.controller});
  final PhonePushController controller;
  @override
  Widget build(BuildContext context) {
    if (!PhonePushController.available) return const SizedBox.shrink();
    return ValueListenableBuilder<bool>(
      valueListenable: controller.enabled,
      builder:(context,enabled,_) => ValueListenableBuilder<bool>(
        valueListenable:controller.busy,
        builder:(context,busy,_) => Card(
          child:SwitchListTile(
            secondary:const Icon(Icons.notifications_active_outlined),
            title:const Text('Phone notifications'),
            subtitle:const Text('New notices and study materials in your notification tray. Allow Android notifications; delivery can be delayed by Android battery or network settings.'),
            value:enabled,
            onChanged:busy?null:(value) async {
              if(!await controller.setEnabled(value)&&context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Phone notifications could not be enabled. Try again later.')));
              }
            },
          ),
        ),
      ),
    );
  }
}
