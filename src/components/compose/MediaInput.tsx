"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { uploadMedia, type MediaKind } from "@/lib/media/upload";
import { isVideoUrl } from "@/lib/media/media-kind";

const IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
const ALL_TYPES = `${IMAGE_TYPES},video/mp4,video/webm,video/quicktime`;

export function MediaInput({
  userId,
  onUploaded,
  imagesOnly = false,
}: {
  userId: string;
  onUploaded: (url: string | null, kind?: MediaKind) => void;
  /** Narrow the picker to stills. An avatar renders through <img>, so a video
   * chosen here would set a photo that silently fails to display everywhere it
   * is read. Refusing it at the picker beats a 50MB upload then a rejection. */
  imagesOnly?: boolean;
}) {
  const t = useTranslations("compose");
  const [preview, setPreview] = useState<string | null>(null);
  const [previewKind, setPreviewKind] = useState<"image" | "video" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (preview?.startsWith("blob:")) {
        URL.revokeObjectURL(preview);
      }
    };
  }, [preview]);

  async function handle(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setErr(null);
    setWarn(null);
    // A18: preview immediately from the local file, preserving true MIME kind
    // because blob: URLs carry no file extension.
    setPreviewKind(file.type.startsWith("video/") ? "video" : "image");
    setPreview(URL.createObjectURL(file));
    if (file.type === "video/quicktime") {
      setWarn("compat");
    }
    const res = await uploadMedia(file, userId);
    setBusy(false);
    if ("error" in res) {
      setErr(res.error);
      setPreview(null);
      setPreviewKind(null);
      onUploaded(null);
      return;
    }
    onUploaded(res.url, res.kind);
  }

  const showVideoPreview =
    preview !== null && (previewKind === "video" || (previewKind === null && isVideoUrl(preview)));

  return (
    <div className="flex flex-col gap-2">
      <label className="text-sm text-muted-foreground">
        {busy ? t("uploading") : t("addPhoto")}
        <input
          type="file"
          accept={imagesOnly ? IMAGE_TYPES : ALL_TYPES}
          onChange={handle}
          className="mt-1 block w-full min-w-0 max-w-full text-sm file:mr-2"
          data-testid="media-input"
          disabled={busy}
        />
      </label>
      {err && (
        <p className="text-destructive text-sm" role="alert">
          {/* Known codes get a sentence; anything else is a storage message we
              cannot translate, so it is shown as-is rather than swallowed. */}
          {["type", "size", "process", "heic_unsupported"].includes(err) ? t(`uploadError.${err}`) : err}
        </p>
      )}
      {warn === "compat" && (
        <p className="text-sm text-muted-foreground" role="note" data-testid="video-compat-warning">
          {t("videoCompatWarning")}
        </p>
      )}
      {preview &&
        (showVideoPreview ? (
          <video
            src={preview}
            controls
            muted
            playsInline
            className="max-h-60 w-full rounded-md bg-black"
            data-testid="media-preview-video"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt=""
            width={800}
            height={600}
            className="h-auto w-full max-h-60 rounded-md object-cover"
            data-testid="media-preview"
          />
        ))}
    </div>
  );
}
