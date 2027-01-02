package com.example.mobile_app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.time.Instant

class EduTrackFcmService : FirebaseMessagingService() {
    companion object {
        const val PREFS = "edutrack_phone_notifications"
        const val CHANNEL = "edutrack-academic"
    }

    override fun onMessageReceived(message: RemoteMessage) {
        // Only accept the data-only EduTrack format. The user may have switched
        // accounts or signed out while an old message was still in transit.
        if (message.notification != null) return
        val data = message.data
        val prefs = getSharedPreferences(PREFS, MODE_PRIVATE)
        val account = prefs.getString("account", null) ?: return
        if (data["recipient"] != account) return
        val event = data["eventId"] ?: return
        if (!event.matches(Regex("pp-[0-9a-f]{32}"))) return
        val seen=prefs.getString("seen", "")!!.split("|").filter { it.isNotEmpty() }
        if(event in seen)return
        val expiry = try { Instant.parse(data["expiresAt"] ?: return).toEpochMilli() } catch (_: Exception) { return }
        if (System.currentTimeMillis() >= expiry) return
        val body = when (data["kind"]) {
            "notice" -> "New notice available. Open EduTrack to view it."
            "material" -> "New study material available. Open EduTrack to view it."
            else -> return
        }
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        if (!manager.areNotificationsEnabled()) return
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(
            NotificationChannel(CHANNEL,"EduTrack academic updates",NotificationManager.IMPORTANCE_DEFAULT)
        )
        // Repeat delivery reuses the same system notification id/tag.
        val intent=Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pending=PendingIntent.getActivity(this,event.hashCode(),intent,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification=NotificationCompat.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("EduTrack").setContentText(body)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true).setContentIntent(pending).build()
        // Recheck immediately before posting to minimize races with local logout.
        if (prefs.getString("account", null)==account) {
            try {
                manager.notify(event,1,notification)
                // Remember only a bounded set of opaque publication ids, and clear on logout.
                if(prefs.getString("account",null)==account)
                    prefs.edit().putString("seen",(seen+event).takeLast(100).joinToString("|")).apply()
            } catch (_: SecurityException) { /* User disabled notifications mid-delivery. */ }
        }
    }
}
