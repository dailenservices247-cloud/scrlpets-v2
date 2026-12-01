import { createClient } from "@/lib/supabase/client";

export const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024; // 25MB raw camera photo input cap
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB final compressed upload cap
export const MAX_IMAGE_DIMENSION = 2048;

const IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

// F4: video upload — Supabase free-tier file cap is 50MB.
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

export type MediaKind = "image" | "video";
export type MediaUploadErrorCode = "type" | "size" | "process" | "heic_unsupported";

const QUALITY_STEPS = [0.88, 0.76, 0.62, 0.5] as const;

function normalizeMediaType(type: string, fileName?: string): string {
  const normalized = type.trim().toLowerCase();
  if (normalized === "image/heic-sequence") return "image/heic";
  if (normalized === "image/heif-sequence") return "image/heif";
  if (!normalized && fileName) {
    const lowerName = fileName.trim().toLowerCase();
    if (lowerName.endsWith(".heic")) return "image/heic";
    if (lowerName.endsWith(".heif")) return "image/heif";
  }
  return normalized;
}

function isHeicMimeType(type: string): boolean {
  return type === "image/heic" || type === "image/heif";
}

function extensionForMimeType(type: string): string {
  if (type === "image/jpeg") return "jpg";
  if (type === "image/webp") return "webp";
  if (type === "image/png") return "png";
  if (type === "video/quicktime") return "mov";
  return type.split("/")[1] || "bin";
}

/** Pure validation, unit-testable. */
export function validateMediaFile(
  type: string,
  size: number,
  fileName?: string,
): { kind: MediaKind } | { error: "type" | "size" } {
  if (!Number.isFinite(size) || size < 0) return { error: "size" };
  const normalized = normalizeMediaType(type, fileName);
  if ((IMAGE_TYPES as readonly string[]).includes(normalized)) {
    return size > MAX_RAW_IMAGE_BYTES ? { error: "size" } : { kind: "image" };
  }
  if (VIDEO_TYPES.includes(normalized)) {
    return size > MAX_VIDEO_BYTES ? { error: "size" } : { kind: "video" };
  }
  return { error: "type" };
}

/** Pure dimension downscaling helper preserving aspect ratio within maxDimension. */
export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension = MAX_IMAGE_DIMENSION,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const largest = Math.max(width, height);
  if (largest <= maxDimension) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxDimension / largest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export async function uploadPhoto(
  file: File,
  userId: string,
): Promise<{ url: string } | { error: string }> {
  const result = await uploadMedia(file, userId);
  if ("error" in result) return result;
  if (result.kind !== "image") return { error: "type" };
  return { url: result.url };
}

type DecodedRaster = {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
};

async function decodeViaImageElement(file: File): Promise<DecodedRaster | null> {
  if (
    typeof Image === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return null;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image_decode_failed"));
      el.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      URL.revokeObjectURL(objectUrl);
      return null;
    }
    return {
      source: img,
      width,
      height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch {
    URL.revokeObjectURL(objectUrl);
    return null;
  }
}

async function decodeImageSource(file: File): Promise<DecodedRaster | null> {
  if (typeof createImageBitmap === "function") {
    try {
      let bitmap: ImageBitmap;
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      } catch {
        bitmap = await createImageBitmap(file);
      }
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            if (typeof bitmap.close === "function") bitmap.close();
          },
        };
      }
      if (typeof bitmap.close === "function") bitmap.close();
    } catch {
      // Fall through to HTMLImageElement fallback (e.g. WebKit HEIC decode)
    }
  }
  return decodeViaImageElement(file);
}

async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), mimeType, quality),
  );
}

/**
 * Strips metadata by re-encoding through a canvas: the decoded pixels are all
 * that survive, so EXIF — including the GPS tags a phone writes by default —
 * cannot reach the bucket. Oversized camera photos are downscaled to
 * `maxDimension` (2048px) and compressed into WebP/JPEG (`<= 5MB`).
 *
 * This matters more here than in most apps. Buyers and sellers arrange to meet
 * in person to hand over an animal, and photos are taken at home; publishing a
 * seller's coordinates with their listing is a physical-safety problem, not
 * just a privacy one.
 *
 * Fails CLOSED. If the image cannot be decoded, re-encoded, or compressed under
 * MAX_UPLOAD_BYTES, the upload is refused rather than falling back to the
 * original bytes — a silent fallback would put the metadata back exactly when
 * something unusual is going on.
 */
const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heif"]);

/** Checks ISO BMFF `ftyp` magic bytes so corrupt or zeroed .heic files fail fast. */
export function hasHeifMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // bytes 4..7 must equal "ftyp"
  if (bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) {
    return false;
  }
  const majorBrand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
  return HEIF_BRANDS.has(majorBrand);
}

export async function stripAndCompressImage(
  file: File,
  maxDimension = MAX_IMAGE_DIMENSION,
): Promise<
  | { blob: Blob; contentType: string; ext: string }
  | { error: "process" | "size" | "heic_unsupported" }
> {
  const normalizedType = normalizeMediaType(file.type, file.name);
  const heic = isHeicMimeType(normalizedType);

  if (typeof document === "undefined") {
    return { error: heic ? "heic_unsupported" : "process" };
  }

  let decoded: DecodedRaster | null = null;
  try {
    decoded = await decodeImageSource(file);
    if (!decoded && heic) {
      const header = new Uint8Array(await file.slice(0, 64).arrayBuffer());
      if (!hasHeifMagicBytes(header)) {
        return { error: "heic_unsupported" };
      }
      const heic2any = (await import("heic2any")).default;
      const converted = await heic2any({
        blob: file,
        toType: "image/jpeg",
        quality: 0.9,
      });
      const jpegBlob = Array.isArray(converted) ? converted[0] : converted;
      if (jpegBlob) {
        const jpegFile = new File(
          [jpegBlob],
          `${file.name.replace(/\.(heic|heif)$/i, "") || "photo"}.jpg`,
          { type: "image/jpeg" },
        );
        decoded = await decodeImageSource(jpegFile);
      }
    }
    if (!decoded) {
      return { error: heic ? "heic_unsupported" : "process" };
    }

    const { width, height } = computeScaledDimensions(
      decoded.width,
      decoded.height,
      maxDimension,
    );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { error: "process" };

    ctx.drawImage(decoded.source, 0, 0, width, height);
    decoded.cleanup();
    decoded = null;

    // Encode to WebP first (supports alpha + strong compression), then fall
    // back to JPEG if the browser's canvas lacks WebP encoding or output
    // still exceeds MAX_UPLOAD_BYTES.
    const candidateFormats: readonly ("image/webp" | "image/jpeg")[] = [
      "image/webp",
      "image/jpeg",
    ];

    let sawOversizedBlob = false;

    for (const targetType of candidateFormats) {
      for (const quality of QUALITY_STEPS) {
        const blob = await canvasToBlob(canvas, targetType, quality);
        if (!blob) continue;
        // Safari returns image/png when image/webp toBlob is unsupported;
        // skip mismatched PNG fallback when trying lossy targets unless small.
        if (targetType === "image/webp" && blob.type && blob.type !== "image/webp") {
          break;
        }
        if (blob.size <= MAX_UPLOAD_BYTES) {
          const finalType = blob.type || targetType;
          return {
            blob,
            contentType: finalType,
            ext: extensionForMimeType(finalType),
          };
        }
        sawOversizedBlob = true;
      }
    }

    return { error: sawOversizedBlob ? "size" : "process" };
  } catch {
    return { error: heic ? "heic_unsupported" : "process" };
  } finally {
    decoded?.cleanup();
  }
}

/**
 * Legacy helper retained for fail-closed pixel-only re-encoding callers.
 * Delegates to `stripAndCompressImage` so EXIF GPS stripping is never bypassed.
 */
export async function stripImageMetadata(file: File): Promise<Blob | null> {
  const result = await stripAndCompressImage(file);
  return "blob" in result ? result.blob : null;
}

/** F4: images and videos share the owner-pathed media bucket. */
export async function uploadMedia(
  file: File,
  userId: string,
): Promise<{ url: string; kind: MediaKind } | { error: string }> {
  const check = validateMediaFile(file.type, file.size, file.name);
  if ("error" in check) return check;

  const supabase = createClient();
  const normalized = normalizeMediaType(file.type, file.name);
  let body: Blob = file;
  let contentType = normalized || file.type;
  let ext = extensionForMimeType(contentType);

  // ponytail: images only. Stripping metadata from a video means demuxing and
  // remuxing it, which is not something to do on the main thread — video
  // location tags remain a known gap, tracked rather than silently implied
  // away. Photos are the overwhelming majority of uploads here.
  if (check.kind === "image") {
    const cleaned = await stripAndCompressImage(file);
    if ("error" in cleaned) return { error: cleaned.error };
    if (cleaned.blob.size > MAX_UPLOAD_BYTES) return { error: "size" };
    body = cleaned.blob;
    contentType = cleaned.contentType;
    ext = cleaned.ext;
  }

  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from("media")
    .upload(path, body, { contentType });
  if (error) return { error: error.message };
  const { data } = supabase.storage.from("media").getPublicUrl(path);
  return { url: data.publicUrl, kind: check.kind };
}

/**
 * Uploads an audio voice note recorded in chat threads to the media bucket.
 */
export async function uploadVoiceNote(
  blob: Blob,
  userId: string,
): Promise<{ url: string } | { error: string }> {
  const supabase = createClient();
  const cleanMime = (blob.type || "audio/webm").split(";")[0].trim() || "audio/webm";
  const ext = cleanMime.includes("mp4") || cleanMime.includes("m4a") ? "m4a" : "webm";
  const path = `${userId}/audio-${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from("media")
    .upload(path, blob, { contentType: cleanMime });

  if (error) return { error: error.message };
  const { data } = supabase.storage.from("media").getPublicUrl(path);
  return { url: data.publicUrl };
}
