import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeScaledDimensions,
  MAX_IMAGE_DIMENSION,
  MAX_RAW_IMAGE_BYTES,
  MAX_UPLOAD_BYTES,
  stripAndCompressImage,
  uploadMedia,
  validateMediaFile,
} from "@/lib/media/upload";

const mockUpload = vi.fn();
const mockGetPublicUrl = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    storage: {
      from: () => ({
        upload: mockUpload,
        getPublicUrl: mockGetPublicUrl,
      }),
    },
  }),
}));

describe("validateMediaFile", () => {
  it("accepts JPEG, PNG, WEBP, HEIC, and HEIF camera photos up to 25MB raw", () => {
    expect(validateMediaFile("image/jpeg", 4 * 1024 * 1024)).toEqual({ kind: "image" });
    expect(validateMediaFile("image/png", 12 * 1024 * 1024)).toEqual({ kind: "image" });
    expect(validateMediaFile("image/webp", 20 * 1024 * 1024)).toEqual({ kind: "image" });
    expect(validateMediaFile("image/heic", 18 * 1024 * 1024)).toEqual({ kind: "image" });
    expect(validateMediaFile("image/heif", MAX_RAW_IMAGE_BYTES)).toEqual({ kind: "image" });
    expect(validateMediaFile("", 8 * 1024 * 1024, "IMG_1234.HEIC")).toEqual({ kind: "image" });
    expect(validateMediaFile("image/png", MAX_RAW_IMAGE_BYTES + 1)).toEqual({ error: "size" });
  });

  it("accepts videos up to 50MB", () => {
    expect(validateMediaFile("video/mp4", 40 * 1024 * 1024)).toEqual({ kind: "video" });
    expect(validateMediaFile("video/webm", 51 * 1024 * 1024)).toEqual({ error: "size" });
    expect(validateMediaFile("video/quicktime", 1024)).toEqual({ kind: "video" });
  });

  it("rejects unsupported types", () => {
    expect(validateMediaFile("application/pdf", 10)).toEqual({ error: "type" });
    expect(validateMediaFile("image/gif", 10)).toEqual({ error: "type" });
    expect(validateMediaFile("", 10, "notes.txt")).toEqual({ error: "type" });
  });
});

describe("computeScaledDimensions", () => {
  it("preserves dimensions already within maxDimension", () => {
    expect(computeScaledDimensions(1600, 1200, MAX_IMAGE_DIMENSION)).toEqual({
      width: 1600,
      height: 1200,
    });
  });

  it("downscales oversized iPhone landscape and portrait photos proportionally", () => {
    expect(computeScaledDimensions(4032, 3024, 2048)).toEqual({
      width: 2048,
      height: 1536,
    });
    expect(computeScaledDimensions(3024, 4032, 2048)).toEqual({
      width: 1536,
      height: 2048,
    });
  });
});

describe("stripAndCompressImage and fail-closed EXIF stripping", () => {
  const originalDocument = globalThis.document;
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  const originalImage = globalThis.Image;

  beforeEach(() => {
    vi.clearAllMocks();
    mockUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://cdn.example.com/media/cleaned.webp" },
    });
  });

  afterEach(() => {
    vi.stubGlobal("document", originalDocument);
    vi.stubGlobal("createImageBitmap", originalCreateImageBitmap);
    vi.stubGlobal("Image", originalImage);
  });

  it("downscales oversized HEIC photos through canvas, strips metadata, and uploads WebP", async () => {
    const drawImage = vi.fn();
    const close = vi.fn();
    const toBlob = vi.fn((cb: (b: Blob | null) => void, mimeType?: string) => {
      cb(new Blob(["cleaned-pixels"], { type: mimeType ?? "image/webp" }));
    });
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toBlob,
    };

    vi.stubGlobal("document", {
      createElement: () => fakeCanvas,
    });
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 4032, height: 3024, close }),
    );

    const rawBytes = new Uint8Array(7 * 1024 * 1024);
    const heicFile = new File([rawBytes], "IMG_0001.HEIC", { type: "image/heic" });

    const res = await uploadMedia(heicFile, "user-123");
    expect(res).toEqual({
      url: "https://cdn.example.com/media/cleaned.webp",
      kind: "image",
    });
    expect(fakeCanvas.width).toBe(2048);
    expect(fakeCanvas.height).toBe(1536);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(mockUpload).toHaveBeenCalledTimes(1);
    const [uploadedPath, uploadedBody, uploadOpts] = mockUpload.mock.calls[0];
    expect(uploadedPath).toMatch(/^user-123\/.*\.webp$/);
    expect(uploadedBody).not.toBe(heicFile);
    expect(uploadOpts).toEqual({ contentType: "image/webp" });
  });

  it("fails closed with heic_unsupported when HEIC cannot decode and never uploads raw bytes", async () => {
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({}), toBlob: vi.fn() }),
    });
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("unsupported")));
    vi.stubGlobal("Image", undefined);

    const heicFile = new File([new Uint8Array(1024)], "IMG_0002.heic", { type: "image/heic" });
    const res = await uploadMedia(heicFile, "user-123");
    expect(res).toEqual({ error: "heic_unsupported" });
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("fails closed with process when non-HEIC image decoding fails", async () => {
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({}), toBlob: vi.fn() }),
    });
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("corrupt")));
    vi.stubGlobal("Image", undefined);

    const badJpeg = new File([new Uint8Array(1024)], "broken.jpg", { type: "image/jpeg" });
    const res = await uploadMedia(badJpeg, "user-123");
    expect(res).toEqual({ error: "process" });
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("fails closed with size if compressed output still exceeds 5MB", async () => {
    const hugeCompressed = { size: MAX_UPLOAD_BYTES + 1024, type: "image/webp" } as Blob;
    const hugeJpeg = { size: MAX_UPLOAD_BYTES + 1024, type: "image/jpeg" } as Blob;
    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: vi.fn() }),
        toBlob: (cb: (b: Blob | null) => void, mime?: string) =>
          cb(mime === "image/jpeg" ? hugeJpeg : hugeCompressed),
      }),
    });
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 2048, height: 2048, close: vi.fn() }),
    );

    const bigFile = new File([new Uint8Array(1024)], "huge.png", { type: "image/png" });
    const result = await stripAndCompressImage(bigFile);
    expect(result).toEqual({ error: "size" });
  });
});
