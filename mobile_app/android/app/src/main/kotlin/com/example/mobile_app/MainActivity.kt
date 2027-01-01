package com.example.mobile_app

import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.IOException
import java.io.Writer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : FlutterActivity() {
    private var materialPreviewChannel: MaterialPreviewChannel? = null
    private val attachmentWorker = Executors.newSingleThreadExecutor()
    private val attachmentBusy = AtomicBoolean(false)

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        materialPreviewChannel = MaterialPreviewChannel(this, flutterEngine.dartExecutor.binaryMessenger)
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

    override fun onDestroy() {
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
