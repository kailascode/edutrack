package com.example.mobile_app

import android.Manifest
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.CancellationSignal
import android.content.pm.PackageManager
import android.app.NotificationManager
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import android.os.Build
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.util.UUID
import java.io.File
import java.io.IOException
import java.io.Writer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : FlutterActivity() {
    private var materialPreviewChannel: MaterialPreviewChannel? = null
    private val attachmentWorker = Executors.newSingleThreadExecutor()
    private val attachmentBusy = AtomicBoolean(false)
    private var pushPermissionResult: MethodChannel.Result? = null
    private var fcmTokenRequested = false
    private val pushPermissionCode = 7321
    private var biometricCancel: CancellationSignal? = null
    private var biometricResult: MethodChannel.Result? = null
    private var biometricVerified = false
    private var biometricRestoring = false

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        materialPreviewChannel = MaterialPreviewChannel(this, flutterEngine.dartExecutor.binaryMessenger)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "edutrack.biometric_unlock")
            .setMethodCallHandler { call, result ->
                val prefs = getSharedPreferences("edutrack_biometric", MODE_PRIVATE)
                when (call.method) {
                    "binding" -> result.success(prefs.getString("account", null))
                    "available" -> result.success(biometricsAvailable())
                    "clear" -> { biometricVerified = false; prefs.edit().clear().commit(); result.success(null) }
                    "bind" -> {
                        val account = call.argument<String>("account")
                        if (!biometricVerified || account.isNullOrBlank() || account.length > 36) {
                            result.error("NOT_AUTHENTICATED", "Verify biometrics first", null)
                        } else {
                            biometricVerified = false
                            if (prefs.edit().putString("account", account).commit()) result.success(null)
                            else result.error("SAVE_FAILED", "Could not save biometric preference", null)
                        }
                    }
                    "authenticate" -> authenticateBiometric(result)
                    "authenticateRestore" -> authenticateBiometric(result, restoring = true)
                    else -> result.notImplemented()
                }
            }
        // No account credentials or FCM tokens are persisted here, only a local binding.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "edutrack.phone_push")
            .setMethodCallHandler { call, result ->
                val prefs = getSharedPreferences(EduTrackFcmService.PREFS, MODE_PRIVATE)
                when (call.method) {
                    "read" -> {
                        val installation = getSharedPreferences("edutrack_phone_installation", MODE_PRIVATE)
                        val deviceId=installation.getString("deviceId",null) ?: UUID.randomUUID().toString().also {
                            installation.edit().putString("deviceId",it).commit()
                        }
                        result.success(mapOf("account" to prefs.getString("account", null), "deviceId" to deviceId))
                    }
                    "token" -> {
                        if (FirebaseApp.getApps(this).isEmpty()) {
                            result.error("NOT_CONFIGURED", "Phone notifications are not configured.", null)
                        } else if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                            if(pushPermissionResult!=null) result.error("BUSY","Waiting for notification permission",null)
                            else {
                                pushPermissionResult=result
                                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), pushPermissionCode)
                            }
                        } else getPushToken(result)
                    }
                    "save" -> {
                        val id = call.argument<String>("account")
                        if (id.isNullOrBlank() || id.length > 36) result.error("INVALID", "Invalid account", null)
                        else if (prefs.edit().putString("account", id).commit()) {
                            if(FirebaseApp.getApps(this).isNotEmpty()) FirebaseMessaging.getInstance().isAutoInitEnabled=true
                            result.success(null)
                        } else result.error("SAVE_FAILED", "Could not save notification preference", null)
                    }
                    "clear" -> {
                        val hadBinding=prefs.contains("account")||fcmTokenRequested
                        // Locally suppress all old account messages before any network request.
                        prefs.edit().clear().commit()
                        val notifications = getSystemService(NotificationManager::class.java)
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            notifications?.activeNotifications?.filter { it.notification.channelId == EduTrackFcmService.CHANNEL || it.notification.channelId == "appwrite-push" }
                                ?.forEach { notifications?.cancel(it.tag, it.id) }
                        } else notifications?.cancelAll()
                        if(hadBinding&&FirebaseApp.getApps(this).isNotEmpty()){
                            val fcm=FirebaseMessaging.getInstance()
                            fcm.isAutoInitEnabled=false
                            fcm.deleteToken()
                        }
                        fcmTokenRequested=false
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
        PDFBoxResourceLoader.init(applicationContext)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "edutrack.study_attachment")
            .setMethodCallHandler { call, result ->
                if (call.method != "extractPdfExcerpt") {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                val path = call.argument<String>("path")
                val length = call.argument<Number>("length")?.toLong()
                if (path == null || length == null || length <= 0 || length > 50_000_000) {
                    result.error("INVALID_SOURCE", "Choose a local PDF up to 50 MB.", null)
                    return@setMethodCallHandler
                }
                if (!attachmentBusy.compareAndSet(false, true)) {
                    result.error("BUSY", "Another PDF is being prepared.", null)
                    return@setMethodCallHandler
                }
                attachmentWorker.execute {
                    try {
                        // Read local data only. PDFBox's scratch files stay inside this app's private cache.
                        val file = File(path).canonicalFile
                        require(file.isFile && file.length() == length)
                        val settings = MemoryUsageSetting
                            .setupMixed(8L * 1024 * 1024, 128L * 1024 * 1024)
                            .setTempDir(cacheDir)
                        val data = PDDocument.load(file, settings).use { pdf ->
                            require(!pdf.isEncrypted && pdf.currentAccessPermission.canExtractContent())
                            val pages = pdf.numberOfPages
                            require(pages > 0)
                            val output = BoundedStudyWriter(12_000)
                            val stripper = PDFTextStripper().apply {
                                startPage = 1
                                endPage = minOf(30, pages)
                            }
                            var partial = pages > 30
                            try {
                                stripper.writeText(pdf, output)
                            } catch (_: StudyTextLimit) {
                                partial = true
                            }
                            mapOf("text" to output.text.toString(), "partial" to partial)
                        }
                        runOnUiThread { result.success(data) }
                    } catch (_: Exception) {
                        // Do not expose file paths, metadata, or parser exception details.
                        runOnUiThread {
                            result.error("PDF_UNREADABLE", "Could not read this PDF locally. Use an unprotected PDF or a study-page image.", null)
                        }
                    } catch (_: LinkageError) {
                        // Optional PDF image codecs are not included in this text-only path.
                        runOnUiThread {
                            result.error("PDF_UNREADABLE", "This PDF needs an unsupported image codec. Use a text PDF or a study-page image.", null)
                        }
                    } finally {
                        attachmentBusy.set(false)
                    }
                }
            }
    }

    private fun biometricsAvailable(): Boolean {
        if (Build.VERSION.SDK_INT < 30) return false
        return getSystemService(BiometricManager::class.java)
            ?.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS
    }

    private fun authenticateBiometric(result: MethodChannel.Result, restoring: Boolean = false) {
        if (!biometricsAvailable() || biometricResult != null) {
            result.success(if (restoring) "passwordRequired" else false)
            return
        }
        biometricVerified = false
        biometricRestoring = restoring
        biometricResult = result
        val signal = CancellationSignal()
        biometricCancel = signal
        fun finish(outcome: String) {
            val pending = biometricResult ?: return
            if (pending !== result) return // Ignore stale cancelled prompts.
            biometricResult = null
            biometricCancel = null
            biometricRestoring = false
            biometricVerified = outcome == "unlocked"
            pending.success(if (restoring) outcome else biometricVerified)
        }
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                BiometricPrompt.Builder(this)
                    .setTitle("Unlock EduTrack")
                    .setSubtitle("Verify your enrolled biometric")
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .setNegativeButton("Use password", mainExecutor) { _, _ -> finish("passwordRequired") }
                    .build().authenticate(signal, mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(auth: BiometricPrompt.AuthenticationResult) { finish("unlocked") }
                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                            // Back and system cancellation preserve the saved session,
                            // whereas explicit password fallback and errors require login.
                            val cancelled = errorCode == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED ||
                                errorCode == BiometricPrompt.BIOMETRIC_ERROR_CANCELED
                            finish(if (cancelled) "cancelled" else "passwordRequired")
                        }
                    })
            } catch (_: Exception) { finish("passwordRequired") }
        } else finish("passwordRequired")
    }

    private fun getPushToken(result: MethodChannel.Result) {
        val manager=getSystemService(NotificationManager::class.java)
        if(manager==null||!manager.areNotificationsEnabled()){
            result.error("PERMISSION_DENIED","Allow EduTrack notifications in Android settings.",null)
            return
        }
        fcmTokenRequested=true
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if(task.isSuccessful)result.success(task.result)
            else result.error("UNAVAILABLE","Could not register phone notifications.",null)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if(requestCode==pushPermissionCode){
            val result=pushPermissionResult ?: return
            pushPermissionResult=null
            if(grantResults.firstOrNull()==PackageManager.PERMISSION_GRANTED)getPushToken(result)
            else result.error("PERMISSION_DENIED","Allow EduTrack notifications in Android settings.",null)
        }
    }

    override fun onDestroy() {
        val pendingBiometric = biometricResult
        val pendingCancellation = biometricCancel
        val restoringBiometric = biometricRestoring
        biometricResult = null
        biometricCancel = null
        biometricRestoring = false
        biometricVerified = false
        pendingCancellation?.cancel()
        pendingBiometric?.success(if (restoringBiometric) "cancelled" else false)
        pushPermissionResult?.error("CANCELLED","Notification registration cancelled",null)
        pushPermissionResult=null
        materialPreviewChannel?.dispose()
        materialPreviewChannel = null
        attachmentWorker.shutdownNow()
        super.onDestroy()
    }
}

private class StudyTextLimit : IOException()
private class BoundedStudyWriter(private val max: Int) : Writer() {
    val text = StringBuilder()
    override fun write(cbuf: CharArray, off: Int, len: Int) {
        val remaining = max - text.length
        val count = minOf(remaining, len)
        if (count > 0) text.append(String(cbuf, off, count))
        if (count < len) throw StudyTextLimit()
    }
    override fun flush() {}
    override fun close() {}
}
