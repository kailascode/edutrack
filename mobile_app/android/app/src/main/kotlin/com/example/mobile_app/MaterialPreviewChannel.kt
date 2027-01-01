package com.example.mobile_app

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.math.ceil

// Only app-private bytes from the authenticated attachment API enter here.
// PDF pages are rasterized locally; no links, scripts, network requests,
// intents, or public storage paths are used.
class MaterialPreviewChannel(private val activity: MainActivity, messenger: BinaryMessenger) {
    private val worker = Executors.newSingleThreadExecutor()
    private val channel = MethodChannel(messenger, "edutrack.material_preview")
    private var renderer: PdfRenderer? = null
    private var session: String? = null
    private var file: File? = null

    init {
        channel.setMethodCallHandler { call, result ->
            if (call.method !in setOf("openPdf", "renderPdfPage", "closePdf")) {
                result.notImplemented()
                return@setMethodCallHandler
            }
            worker.execute {
                try {
                    val response: Any? = when (call.method) {
                        "openPdf" -> open(call.argument<ByteArray>("bytes") ?: error("Missing PDF"))
                        "renderPdfPage" -> render(
                            call.argument<String>("session") ?: error("Missing session"),
                            call.argument<Number>("page")?.toInt() ?: error("Missing page")
                        )
                        else -> {
                            if (session == call.argument<String>("session")) closeCurrent()
                            null
                        }
                    }
                    activity.runOnUiThread { result.success(response) }
                } catch (_: Exception) {
                    activity.runOnUiThread { result.error("PREVIEW_UNAVAILABLE", "This PDF cannot be previewed. Download the original instead.", null) }
                } catch (_: OutOfMemoryError) {
                    closeCurrent()
                    activity.runOnUiThread { result.error("PREVIEW_UNAVAILABLE", "This PDF is too complex to preview on this device.", null) }
                }
            }
        }
    }

    private fun open(bytes: ByteArray): Map<String, Any> {
        require(bytes.size in 5..50_000_000 && String(bytes.copyOfRange(0, 5), Charsets.US_ASCII) == "%PDF-")
        closeCurrent()
        val temp = File.createTempFile("edutrack-material-", ".pdf", activity.cacheDir)
        file = temp
        try {
            temp.writeBytes(bytes)
            val descriptor = ParcelFileDescriptor.open(temp, ParcelFileDescriptor.MODE_READ_ONLY)
            val opened = try { PdfRenderer(descriptor) } catch (e: Exception) { descriptor.close(); throw e }
            renderer = opened
            require(opened.pageCount > 0)
            val id = UUID.randomUUID().toString()
            session = id
            // Android's file descriptor retains the bytes after unlinking; no
            // persistent preview copy is needed on disk.
            if (temp.delete()) file = null
            return mapOf("session" to id, "pageCount" to opened.pageCount)
        } catch (e: Exception) {
            closeCurrent()
            throw e
        }
    }

    private fun render(id: String, pageNumber: Int): ByteArray {
        val pdf = renderer ?: error("No PDF")
        require(id == session && pageNumber in 0 until pdf.pageCount)
        pdf.openPage(pageNumber).use { page ->
            require(page.width > 0 && page.height > 0)
            val scale = minOf(2.0, 1440.0 / page.width, 2000.0 / page.height)
            val bitmap = Bitmap.createBitmap(
                ceil(page.width * scale).toInt().coerceAtLeast(1),
                ceil(page.height * scale).toInt().coerceAtLeast(1),
                Bitmap.Config.ARGB_8888
            )
            try {
                bitmap.eraseColor(Color.WHITE)
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                return ByteArrayOutputStream().use { output ->
                    require(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
                    output.toByteArray()
                }
            } finally {
                bitmap.recycle()
            }
        }
    }

    private fun closeCurrent() {
        try { renderer?.close() } catch (_: Exception) {}
        renderer = null
        session = null
        try { file?.delete() } catch (_: Exception) {}
        file = null
    }

    fun dispose() {
        channel.setMethodCallHandler(null)
        worker.execute { closeCurrent() }
        worker.shutdown()
    }
}