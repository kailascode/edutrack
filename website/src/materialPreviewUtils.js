const suffix = name => String(name || "").toLowerCase().split(".").pop();
const formats = {
  pdf: ["pdf", "application/pdf"],
  png: ["image", "image/png"], jpg: ["image", "image/jpeg"], jpeg: ["image", "image/jpeg"],
  gif: ["image", "image/gif"], webp: ["image", "image/webp"],
  txt: ["text", "text/plain"],
  docx: ["office", "text/plain"], xlsx: ["office", "text/plain"],
  mp3: ["audio", "audio/mpeg"], m4a: ["audio", "audio/mp4"],
  mp4: ["video", "video/mp4"]
};

export function supportsMaterialPreview(fileName) {
  return Object.prototype.hasOwnProperty.call(formats, suffix(fileName));
}

function signature(bytes, offset, values) {
  return values.every((value, index) => bytes[offset + index] === value);
}
function ascii(bytes, offset, value) {
  return signature(bytes, offset, Array.from(value, c => c.charCodeAt(0)));
}

// Preview only a narrow, verified allowlist. Never render arbitrary HTML, SVG,
// scripts, or server-provided MIME strings. Use text nodes for plain text.
export function classifyMaterialPreview(fileName, bytes, size) {
  const ext = suffix(fileName);
  const format = formats[ext];
  if (!format || !bytes?.length) return null;
  const ok = {
    pdf: () => ascii(bytes, 0, "%PDF-"),
    png: () => signature(bytes, 0, [137, 80, 78, 71, 13, 10, 26, 10]),
    jpg: () => signature(bytes, 0, [255, 216, 255]),
    jpeg: () => signature(bytes, 0, [255, 216, 255]),
    gif: () => ascii(bytes, 0, "GIF87a") || ascii(bytes, 0, "GIF89a"),
    webp: () => ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP"),
    txt: () => size <= 1024 * 1024,
    docx: () => signature(bytes, 0, [80, 75, 3, 4]),
    xlsx: () => signature(bytes, 0, [80, 75, 3, 4]),
    mp3: () => ascii(bytes, 0, "ID3") || (bytes[0] === 255 && (bytes[1] & 224) === 224),
    m4a: () => ascii(bytes, 4, "ftyp"),
    mp4: () => ascii(bytes, 4, "ftyp")
  }[ext]();
  return ok ? { kind: format[0], mimeType: format[1] } : null;
}
