import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

enum BiometricRestoreResult { unlocked, cancelled, passwordRequired }

/// Optional local unlock only after a valid server session; never stores passwords.
class BiometricUnlock {
  static const _channel=MethodChannel('edutrack.biometric_unlock');
  @visibleForTesting static bool? debugAndroidOverride;
  static bool get _android=>debugAndroidOverride??(!kIsWeb&&Platform.isAndroid);
  static Future<BiometricRestoreResult> unlockRestore(String account) async {
    if(!_android)return BiometricRestoreResult.unlocked;
    try {
      final binding=await _channel.invokeMethod<String>('binding');
      if(binding==null)return BiometricRestoreResult.unlocked;
      if(account.isEmpty||binding!=account)return BiometricRestoreResult.passwordRequired;
      // Unlike enrollment, restored-session authentication must distinguish Back
      // from selecting the password alternative or encountering an auth error.
      final outcome=await _channel.invokeMethod<String>('authenticateRestore');
      return switch(outcome){
        'unlocked' => BiometricRestoreResult.unlocked,
        'cancelled' => BiometricRestoreResult.cancelled,
        _ => BiometricRestoreResult.passwordRequired,
      };
    } catch (_) { return BiometricRestoreResult.passwordRequired; }
  }
  static Future<void> clear() async {
    if(!_android)return;
    try { await _channel.invokeMethod<void>('clear'); } catch (_) {}
  }
  static Future<void> offer(BuildContext context,String account) async {
    if(!_android||account.isEmpty)return;
    try {
      if(await _channel.invokeMethod<bool>('available')!=true||!context.mounted)return;
      final binding=await _channel.invokeMethod<String>('binding');
      if(binding==account)return;
      if(!context.mounted)return;
      final agreed=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
        title:const Text('Unlock with biometrics?'),
        content:const Text('Use your enrolled fingerprint or supported face unlock to open this saved EduTrack session. You can always sign in with your password instead.'),
        actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Not now')),FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('Enable'))],
      ));
      if(agreed==true&&await _channel.invokeMethod<bool>('authenticate')==true) {
        await _channel.invokeMethod<void>('bind',{'account':account});
      } else { await _channel.invokeMethod<void>('clear'); }
    } catch (_) { /* Password login remains available. */ }
  }
}
