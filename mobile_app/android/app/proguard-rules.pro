# PDFBox-Android v2.0.27.0 intentionally supports JPX decoding as optional.
# JPXFilter.readJPX checks Class.forName before invoking this decoder and throws
# MissingImageReaderException when absent. We extract PDF text only; no JPX images,
# no image-rendering path, no scanned-PDF OCR. Do not add broad suppressions.
# https://github.com/TomRoush/PdfBox-Android/blob/v2.0.27.0/README.md#reading-jpx-images
-dontwarn com.gemalto.jp2.JP2Decoder
