"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createPost, editPost } from "@/lib/compose/actions";
import { createVideoPost } from "@/lib/watch/actions";
import { applyAttribution } from "./attribution";
import type { ComposeAttribution } from "./ComposerTabs";
import { MediaInput } from "./MediaInput";
import { isVideoUrl } from "@/lib/media/media-kind";
import { isEmbedUrl, parseEmbedUrl, resolveMediaProvider } from "@/lib/media/embeds";
import { EmbedPlayer } from "@/components/feed/EmbedPlayer";
import { CreaturePicker } from "./CreaturePicker";
import { Button } from "@/components/ui/button";
import { ComposerAiAssist } from "@/components/ai/ComposerAiAssist";
import { capture } from "@/lib/analytics";
import type { MyGroup } from "@/lib/groups/queries";
import {
  Link2,
  Upload,
  Share2,
  X,
  MapPin,
  Smile,
  Sparkles,
  HeartHandshake,
  Music,
  Calendar,
} from "lucide-react";
import { cn } from "@/lib/utils";

type PostFormProps =
  | {
      userId: string;
      creatures: { id: string; name: string }[];
      attribution: ComposeAttribution;
      groups?: MyGroup[];
      disabled?: boolean;
      initialMode?: "post" | "reel" | "long_video";
      initialMediaFocus?: boolean;
      initialTagFocus?: boolean;
      onSwitchToListing?: () => void;
      edit?: never;
    }
  | {
      userId: string;
      edit: {
        id: string;
        body: string;
        mediaUrl: string | null;
        returnPath: string;
      };
      creatures?: never;
      attribution?: never;
      groups?: never;
      disabled?: never;
      initialMode?: never;
      initialMediaFocus?: never;
      initialTagFocus?: never;
      onSwitchToListing?: never;
    };

export function PostForm(props: PostFormProps) {
  const { userId, onSwitchToListing } = props;
  const edit = props.edit;
  const creatures = props.creatures ?? [];
  const attribution = props.attribution;
  const groups = props.groups ?? [];
  const disabled = props.disabled ?? false;
  const initialMode = props.initialMode ?? "post";
  const initialMediaFocus = props.initialMediaFocus ?? false;
  const initialTagFocus = props.initialTagFocus ?? false;
  const isEditing = Boolean(edit);
  const mediaSectionRef = useRef<HTMLDivElement>(null);
  const creatureSectionRef = useRef<HTMLDivElement>(null);
  const t = useTranslations("compose");
  const tc = useTranslations("content");
  const router = useRouter();
  const [body, setBody] = useState(edit?.body ?? "");
  const [mediaUrl, setMediaUrl] = useState<string | null>(edit?.mediaUrl ?? null);
  // F4: a video upload or social embed turns the post into a reel or long video.
  const [videoKind, setVideoKind] = useState<"reel" | "long_video">(
    initialMode === "long_video" ? "long_video" : "reel",
  );
  const [mediaMode, setMediaMode] = useState<"upload" | "link">(
    initialMode === "long_video" ? "link" : "upload",
  );
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [durationSeconds, setDurationSeconds] = useState("");
  const [prevInitialMode, setPrevInitialMode] = useState(initialMode);

  if (initialMode !== prevInitialMode) {
    setPrevInitialMode(initialMode);
    if (initialMode === "reel" || initialMode === "long_video") {
      setVideoKind(initialMode);
    }
  }
  const [socialLinkInput, setSocialLinkInput] = useState("");
  const [socialLinkError, setSocialLinkError] = useState<string | null>(null);
  const [syndicate, setSyndicate] = useState(false);
  const [platforms, setPlatforms] = useState<string[]>(["youtube", "instagram", "facebook"]);
  const [creatureId, setCreatureId] = useState<string | null>(null);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [feeling, setFeeling] = useState<{ emoji: string; label: string } | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  const [lifeUpdate, setLifeUpdate] = useState<string | null>(null);
  const [musicTrack, setMusicTrack] = useState<string | null>(null);
  const [fundraiser, setFundraiser] = useState<string | null>(null);
  const [eventTag, setEventTag] = useState<string | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<
    "feeling" | "location" | "lifeUpdate" | "music" | "fundraiser" | "event" | null
  >(null);
  const [locationInput, setLocationInput] = useState("");
  const [fundraiserInput, setFundraiserInput] = useState("");
  const [eventInput, setEventInput] = useState("");

  useEffect(() => {
    if (isEditing) return;
    if (initialMediaFocus) {
      mediaSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      mediaSectionRef.current?.querySelector<HTMLInputElement>('[data-testid="media-input"]')?.focus();
    } else if (initialTagFocus) {
      creatureSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      creatureSectionRef.current?.querySelector<HTMLSelectElement>("#creature-picker")?.focus();
    }
  }, [initialMediaFocus, initialTagFocus, isEditing]);

  const FEELINGS = [
    { emoji: "🐾", label: "Playful" },
    { emoji: "💤", label: "Sleepy" },
    { emoji: "🥳", label: "Celebrating" },
    { emoji: "🎓", label: "Training" },
    { emoji: "🏖️", label: "Exploring" },
    { emoji: "❤️", label: "Loved" },
    { emoji: "🩺", label: "Recovering" },
  ];

  const LIFE_UPDATES = [
    "🐶 Welcomed New Family Pet",
    "🎂 Pet Birthday Celebration",
    "🎓 Training School Graduation",
    "🏆 Show Ring Championship / Title",
    "🌈 In Loving Memory & Gotcha Day",
  ];

  const MUSIC_TRACKS = [
    "Lofi Paws (Chill Beats) 🎵",
    "Puppy Joy Ride (Upbeat) 🎶",
    "Gentle Rain & Purrs (Ambient) 🌧️",
    "Field Sprint (Energetic) 🐕",
  ];
  // Group posts are person-voice only, matching the in-group composer; group_id
  // is frozen after publish (RESTRICTIVE update policy), so editing never shows it.
  const groupChoiceVisible =
    !isEditing && groups.length > 0 && attribution?.postingAsType === "person";
  const chosenGroup = groupChoiceVisible ? groups.find((g) => g.id === groupId) ?? null : null;

  function handleSocialLinkChange(url: string) {
    setSocialLinkInput(url);
    setSocialLinkError(null);
    const trimmed = url.trim();
    if (!trimmed) {
      setMediaUrl(null);
      return;
    }
    const parsed = parseEmbedUrl(trimmed);
    if (parsed) {
      setMediaUrl(trimmed);
      setVideoKind(parsed.kind === "reel" ? "reel" : "long_video");
    } else {
      setSocialLinkError("Please enter a valid YouTube, Instagram, Facebook, TikTok, or Twitch link.");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);

    let finalBody = body;
    const metaTags: string[] = [];
    if (feeling) metaTags.push(`— feeling ${feeling.emoji} ${feeling.label}`);
    if (location) metaTags.push(`at 📍 ${location}`);
    if (lifeUpdate) metaTags.push(`✨ ${lifeUpdate}`);
    if (musicTrack) metaTags.push(`🎵 Listening to ${musicTrack}`);
    if (fundraiser) metaTags.push(`❤️ Supporting: ${fundraiser}`);
    if (eventTag) metaTags.push(`📅 Event: ${eventTag}`);
    if (metaTags.length > 0) {
      const summary = metaTags.join(" · ");
      finalBody = finalBody.trim() ? `${finalBody}\n\n${summary}` : summary;
    }

    const isVideoMode =
      !edit &&
      (initialMode === "reel" ||
        initialMode === "long_video" ||
        isVideoUrl(mediaUrl) ||
        isEmbedUrl(mediaUrl));

    const fd = new FormData();
    fd.set("body", finalBody);
    fd.set("mediaUrl", mediaUrl ?? "");
    if (isVideoMode) {
      fd.set("contentType", videoKind);
      const resolvedProvider = resolveMediaProvider({
        mediaUrl,
        externalVideoUrl: isEmbedUrl(mediaUrl) ? mediaUrl : null,
      });
      fd.set("mediaProvider", resolvedProvider);
      if (isEmbedUrl(mediaUrl) && mediaUrl) {
        fd.set("externalVideoUrl", mediaUrl);
      }
      if (thumbnailUrl.trim()) fd.set("thumbnailUrl", thumbnailUrl.trim());
      if (durationSeconds.trim()) fd.set("durationSeconds", durationSeconds.trim());
    }
    if (syndicate) {
      fd.set("syndicate", "true");
      fd.set("syndicatePlatforms", platforms.join(","));
    }
    if (edit) {
      const res = await editPost(edit.id, fd);
      setBusy(false);
      if (!res.ok) {
        setErr(t("errorRequired"));
        return;
      }
      capture("content_edited", { content_type: "post", has_media: !!mediaUrl });
      router.push(edit.returnPath);
      return;
    }

    if (creatureId) fd.set("creatureId", creatureId);
    if (chosenGroup) fd.set("groupId", chosenGroup.id);
    applyAttribution(fd, attribution!);

    if (isVideoMode) {
      const vRes = await createVideoPost(fd);
      setBusy(false);
      if (!vRes.ok) {
        if (vRes.error === "video_required") {
          setErr("Upload a video file or paste a valid YouTube, Instagram, Facebook, TikTok, or Twitch link.");
        } else if (vRes.error === "invalid_embed_url") {
          setErr("Please enter a valid YouTube, Instagram, Facebook, TikTok, or Twitch link.");
        } else {
          setErr(t("errorRequired"));
        }
        return;
      }
      capture("post_created", {
        has_media: !!mediaUrl,
        has_creature: !!creatureId,
        in_group: !!chosenGroup,
      });
      if (initialMode === "reel" || initialMode === "long_video") {
        router.push(videoKind === "reel" ? `/watch/reel/${vRes.id}` : `/watch/${vRes.id}`);
      } else {
        router.push(chosenGroup ? `/groups/${chosenGroup.slug}` : "/");
      }
      return;
    }

    const res = await createPost(fd);
    setBusy(false);
    if (!res.ok) {
      setErr(t("errorRequired"));
      return;
    }
    capture("post_created", {
      has_media: !!mediaUrl,
      has_creature: !!creatureId,
      in_group: !!chosenGroup,
    });
    // A group post lives on the group timeline — land where it landed.
    router.push(chosenGroup ? `/groups/${chosenGroup.slug}` : "/");
    // Same race as ListingForm: a refresh in the same tick as a push cancels the
    // navigation, leaving the form up with the save already written. It has not
    // bitten here yet because these targets render fast, which is exactly why it
    // is worth removing before one of them does not.

  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 pt-4"
      data-testid={isEditing ? "edit-post-form" : "post-form"}
    >
      {/* Status badges pill — styled strictly in Brand House palette */}
      {(feeling || location || lifeUpdate || musicTrack || fundraiser || eventTag) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-muted/30 p-2.5 text-xs">
          {feeling && (
            <span className="flex items-center gap-1 rounded-md bg-primary/15 border border-primary/30 px-2 py-0.5 text-brand-link">
              <span>{feeling.emoji} Feeling {feeling.label}</span>
              <button type="button" onClick={() => setFeeling(null)} className="ml-1 text-muted-foreground hover:text-foreground">×</button>
            </span>
          )}
          {location && (
            <span className="flex items-center gap-1 rounded-md bg-secondary/15 border border-secondary/30 px-2 py-0.5 text-secondary-foreground">
              <MapPin className="size-3" />
              <span>{location}</span>
              <button type="button" onClick={() => setLocation(null)} className="ml-1 text-muted-foreground hover:text-foreground">×</button>
            </span>
          )}
          {lifeUpdate && (
            <span className="flex items-center gap-1 rounded-md border border-amber-700/35 bg-amber-500/15 px-2 py-0.5 text-amber-900 dark:border-accent/30 dark:bg-accent/15 dark:text-accent">
              <Sparkles className="size-3" />
              <span>{lifeUpdate}</span>
              <button type="button" onClick={() => setLifeUpdate(null)} className="ml-1 text-muted-foreground hover:text-foreground">×</button>
            </span>
          )}
          {musicTrack && (
            <span className="flex items-center gap-1 rounded-md bg-primary/15 border border-primary/30 px-2 py-0.5 text-brand-link">
              <Music className="size-3" />
              <span>{musicTrack}</span>
              <button type="button" onClick={() => setMusicTrack(null)} className="ml-1 text-muted-foreground hover:text-foreground">×</button>
            </span>
          )}
          {fundraiser && (
            <span className="flex items-center gap-1 rounded-md bg-primary/15 border border-primary/30 px-2 py-0.5 text-brand-link">
              <HeartHandshake className="size-3" />
              <span>{fundraiser}</span>
              <button type="button" onClick={() => setFundraiser(null)} className="ml-1 text-muted-foreground hover:text-foreground">×</button>
            </span>
          )}
          {eventTag && (
            <span className="flex items-center gap-1 rounded-md bg-secondary/15 border border-secondary/30 px-2 py-0.5 text-secondary-foreground">
              <Calendar className="size-3" />
              <span>{eventTag}</span>
              <button type="button" onClick={() => setEventTag(null)} className="ml-1 text-muted-foreground hover:text-foreground">×</button>
            </span>
          )}
        </div>
      )}

      <textarea
        className="min-h-28 rounded-xl border border-input bg-transparent p-3 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
        placeholder={t("bodyPlaceholder")}
        aria-label={t("bodyPlaceholder")}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        data-testid="post-body"
      />
      {!isEditing && (
        <ComposerAiAssist
          mode="post"
          draft={body}
          onApply={(suggestion) => setBody(suggestion)}
        />
      )}

      {/* Facebook-style 'Add to your post' bar — accessible & Brand House aligned */}
      {!isEditing && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/20 p-2.5" data-testid="post-facebook-toolbar">
          <span className="text-xs font-semibold text-foreground">Add to your post</span>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              title="Upload Photo or Video"
              aria-label="Upload Photo or Video"
              onClick={() => {
                setMediaMode("upload");
                setActiveDrawer(null);
                requestAnimationFrame(() => {
                  const input = mediaSectionRef.current?.querySelector<HTMLInputElement>(
                    '[data-testid="media-input"]',
                  );
                  input?.focus();
                  input?.click();
                });
              }}
              className="grid size-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
              data-testid="post-add-photo"
            >
              <Upload className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              title="Feelings / Activity"
              aria-label="Feelings or activity"
              onClick={() => setActiveDrawer(activeDrawer === "feeling" ? null : "feeling")}
              className={cn(
                "grid size-8 place-items-center rounded-lg transition",
                activeDrawer === "feeling" ? "bg-primary/20 text-brand-link" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              data-testid="post-add-feeling"
            >
              <Smile className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              title="Check in / Location"
              aria-label="Check in or location"
              onClick={() => setActiveDrawer(activeDrawer === "location" ? null : "location")}
              className={cn(
                "grid size-8 place-items-center rounded-lg transition",
                activeDrawer === "location" ? "bg-primary/20 text-brand-link" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              data-testid="post-add-location"
            >
              <MapPin className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              title="Life Update / Milestone"
              aria-label="Life update or milestone"
              onClick={() => setActiveDrawer(activeDrawer === "lifeUpdate" ? null : "lifeUpdate")}
              className={cn(
                "grid size-8 place-items-center rounded-lg transition",
                activeDrawer === "lifeUpdate" ? "bg-primary/20 text-brand-link" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              data-testid="post-add-milestone"
            >
              <Sparkles className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              title="Mood Tag"
              aria-label="Mood or soundtrack tag"
              onClick={() => setActiveDrawer(activeDrawer === "music" ? null : "music")}
              className={cn(
                "grid size-8 place-items-center rounded-lg transition",
                activeDrawer === "music" ? "bg-primary/20 text-brand-link" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              data-testid="post-add-music"
            >
              <Music className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              title="Cause / Fundraiser Tag"
              aria-label="Cause or fundraiser note"
              onClick={() => setActiveDrawer(activeDrawer === "fundraiser" ? null : "fundraiser")}
              className={cn(
                "grid size-8 place-items-center rounded-lg transition",
                activeDrawer === "fundraiser" ? "bg-primary/20 text-brand-link" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              data-testid="post-add-fundraiser"
            >
              <HeartHandshake className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              title="Event / Meetup"
              aria-label="Event or meetup note"
              onClick={() => setActiveDrawer(activeDrawer === "event" ? null : "event")}
              className={cn(
                "grid size-8 place-items-center rounded-lg transition",
                activeDrawer === "event" ? "bg-primary/20 text-brand-link" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              data-testid="post-add-event"
            >
              <Calendar className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      )}

      {/* Interactive Drawers for Facebook-style attachments */}
      {activeDrawer === "feeling" && (
        <div className="rounded-xl border border-border/80 bg-card p-3 shadow-sm" data-testid="drawer-feeling">
          <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground mb-2">How are you or your pet feeling?</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {FEELINGS.map((f) => (
              <button
                key={f.label}
                type="button"
                onClick={() => {
                  setFeeling(f);
                  setActiveDrawer(null);
                }}
                className="flex items-center gap-2 p-2 rounded-lg border border-border/60 hover:bg-muted text-xs font-medium"
              >
                <span>{f.emoji}</span>
                <span>{f.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {activeDrawer === "location" && (
        <div className="rounded-xl border border-border/80 bg-card p-3 shadow-sm" data-testid="drawer-location">
          <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Where are you?</p>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="e.g. Central Bark Dog Park or City, State"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              className="flex-1 rounded-lg border border-input bg-background px-3 py-1.5 text-xs focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (locationInput.trim()) {
                  setLocation(locationInput.trim());
                  setLocationInput("");
                  setActiveDrawer(null);
                }
              }}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Set Location
            </button>
          </div>
        </div>
      )}

      {activeDrawer === "lifeUpdate" && (
        <div className="rounded-xl border border-border/80 bg-card p-3 shadow-sm" data-testid="drawer-milestone">
          <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground mb-2">Choose a Life Update</p>
          <div className="space-y-1.5">
            {LIFE_UPDATES.map((update) => (
              <button
                key={update}
                type="button"
                onClick={() => {
                  setLifeUpdate(update);
                  setActiveDrawer(null);
                }}
                className="w-full text-left p-2 rounded-lg border border-border/60 hover:bg-muted text-xs font-medium"
              >
                {update}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeDrawer === "music" && (
        <div className="rounded-xl border border-border/80 bg-card p-3 shadow-sm" data-testid="drawer-music">
          <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground mb-2">Add mood / vibe caption tag</p>
          <div className="space-y-1.5">
            {MUSIC_TRACKS.map((track) => (
              <button
                key={track}
                type="button"
                onClick={() => {
                  setMusicTrack(track);
                  setActiveDrawer(null);
                }}
                className="w-full text-left p-2 rounded-lg border border-border/60 hover:bg-muted text-xs font-medium flex items-center justify-between"
              >
                <span>{track}</span>
                <span className="text-micro text-muted-foreground">Caption tag</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {activeDrawer === "fundraiser" && (
        <div className="rounded-xl border border-border/80 bg-card p-3 shadow-sm" data-testid="drawer-fundraiser">
          <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Mention a cause or rescue note</p>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="e.g. Support Local Humane Society Supply Drive"
              value={fundraiserInput}
              onChange={(e) => setFundraiserInput(e.target.value)}
              className="flex-1 rounded-lg border border-input bg-background px-3 py-1.5 text-xs focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (fundraiserInput.trim()) {
                  setFundraiser(fundraiserInput.trim());
                  setFundraiserInput("");
                  setActiveDrawer(null);
                }
              }}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Add Note
            </button>
          </div>
        </div>
      )}

      {activeDrawer === "event" && (
        <div className="rounded-xl border border-border/80 bg-card p-3 shadow-sm" data-testid="drawer-event">
          <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Link an event or meetup</p>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="e.g. Annual Golden Retriever Meetup · Saturday 10am"
              value={eventInput}
              onChange={(e) => setEventInput(e.target.value)}
              className="flex-1 rounded-lg border border-input bg-background px-3 py-1.5 text-xs focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (eventInput.trim()) {
                  setEventTag(eventInput.trim());
                  setEventInput("");
                  setActiveDrawer(null);
                }
              }}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Attach Event
            </button>
          </div>
        </div>
      )}
      {isEditing && mediaUrl && (
        <div className="rounded-xl border border-border/70 p-3" data-testid="current-media">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={mediaUrl} alt="" className="max-h-56 w-full rounded-lg object-cover" />
          <Button type="button" variant="outline" className="mt-3" onClick={() => setMediaUrl(null)}>
            {tc("removePhoto")}
          </Button>
        </div>
      )}

      {!isEditing && (
        <div className="space-y-3" ref={mediaSectionRef}>
          <div className="flex items-center gap-1.5 border-b border-border/60 pb-2">
            <button
              type="button"
              onClick={() => {
                setMediaMode("upload");
                if (isEmbedUrl(mediaUrl)) setMediaUrl(null);
              }}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mediaMode === "upload"
                  ? "bg-primary/15 text-brand-link"
                  : "text-muted-foreground hover:bg-muted/40"
              }`}
              data-testid="tab-media-upload"
            >
              <Upload className="size-3.5" />
              <span>Upload File</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMediaMode("link");
                if (!isEmbedUrl(mediaUrl)) setMediaUrl(null);
              }}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mediaMode === "link"
                  ? "bg-primary/15 text-brand-link"
                  : "text-muted-foreground hover:bg-muted/40"
              }`}
              data-testid="tab-media-link"
            >
              <Link2 className="size-3.5" />
              <span>Paste Video Link (YouTube, IG, FB, TikTok)</span>
            </button>
          </div>

          {mediaMode === "upload" ? (
            <MediaInput userId={userId} onUploaded={(url) => setMediaUrl(url)} />
          ) : (
            <div className="space-y-2">
              <label className="text-xs text-muted-foreground block">
                Paste YouTube, Instagram Reel, Facebook Video, or TikTok link:
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=... or https://instagram.com/reel/..."
                  value={socialLinkInput}
                  onChange={(e) => handleSocialLinkChange(e.target.value)}
                  className="flex-1 min-h-10 rounded-lg border border-input bg-transparent px-3 py-2 text-xs"
                  data-testid="social-link-input"
                />
                {socialLinkInput && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 rounded-full"
                    onClick={() => handleSocialLinkChange("")}
                    aria-label="Clear link"
                  >
                    <X className="size-3.5" />
                  </Button>
                )}
              </div>
              {socialLinkError && (
                <p className="text-xs text-destructive" role="alert">
                  {socialLinkError}
                </p>
              )}
              {mediaUrl && isEmbedUrl(mediaUrl) && (
                <div className="rounded-xl border border-border/70 p-3 bg-muted/20">
                  <p className="text-micro text-muted-foreground mb-2 font-medium">Embed Preview</p>
                  <EmbedPlayer src={mediaUrl} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {isEditing && (
        <MediaInput userId={userId} onUploaded={(url) => setMediaUrl(url)} />
      )}

      {!isEditing &&
        (initialMode === "reel" ||
          initialMode === "long_video" ||
          isVideoUrl(mediaUrl) ||
          isEmbedUrl(mediaUrl)) && (
          <div className="flex flex-col gap-3 rounded-xl border border-border/60 bg-muted/15 p-3">
            <div className="flex flex-col gap-1.5 self-start">
              <p className="text-micro font-medium text-muted-foreground">Select Format:</p>
              <div className="flex gap-1 rounded-full bg-muted/45 p-1" role="group" aria-label={t("videoKindLabel")}>
                <button
                  key="reel"
                  type="button"
                  onClick={() => setVideoKind("reel")}
                  aria-pressed={videoKind === "reel"}
                  data-testid="video-kind-reel"
                  className={
                    "min-h-9 rounded-full px-4 text-xs font-semibold transition " +
                    (videoKind === "reel" ? "bg-primary/15 text-brand-link" : "text-muted-foreground hover:bg-muted")
                  }
                >
                  Reel / Short (Vertical)
                </button>
                <button
                  key="long_video"
                  type="button"
                  onClick={() => setVideoKind("long_video")}
                  aria-pressed={videoKind === "long_video"}
                  data-testid="video-kind-long_video"
                  className={
                    "min-h-9 rounded-full px-4 text-xs font-semibold transition " +
                    (videoKind === "long_video" ? "bg-primary/15 text-brand-link" : "text-muted-foreground hover:bg-muted")
                  }
                >
                  Full Video / Stream (16:9)
                </button>
              </div>
            </div>
            {(initialMode === "reel" || initialMode === "long_video") && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-micro font-medium text-muted-foreground">
                  Thumbnail URL (optional)
                  <input
                    type="url"
                    placeholder="https://..."
                    value={thumbnailUrl}
                    onChange={(e) => setThumbnailUrl(e.target.value)}
                    data-testid="video-thumbnail-input"
                    className="min-h-9 rounded-lg border border-input bg-transparent px-2.5 text-xs text-foreground"
                  />
                </label>
                <label className="flex flex-col gap-1 text-micro font-medium text-muted-foreground">
                  Duration in seconds (optional)
                  <input
                    type="number"
                    min={1}
                    max={86400}
                    placeholder="e.g. 180"
                    value={durationSeconds}
                    onChange={(e) => setDurationSeconds(e.target.value)}
                    data-testid="video-duration-input"
                    className="min-h-9 rounded-lg border border-input bg-transparent px-2.5 text-xs text-foreground"
                  />
                </label>
              </div>
            )}
          </div>
        )}
      {!isEditing && (
        <div ref={creatureSectionRef}>
          <CreaturePicker creatures={creatures} value={creatureId} onChange={setCreatureId} />
        </div>
      )}
      {groupChoiceVisible && (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("groupLabel")}
          <select
            value={groupId ?? ""}
            onChange={(e) => setGroupId(e.target.value || null)}
            data-testid="post-group-select"
            className="min-h-11 rounded-xl border border-input bg-card px-3 py-2"
          >
            <option value="">{t("groupNone")}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          {/* Groups are public and posting into one redirects to the group
              timeline, so without this the author never finds out their post
              also went to every feed on the site. Said BEFORE the choice, not
              after the post. */}
          <span className="text-xs font-normal text-muted-foreground" data-testid="group-public-notice">
            {t("groupPublicNotice")}
          </span>
        </label>
      )}
      {!isEditing && (
        <div className="rounded-xl border border-border/60 bg-muted/15 p-3" data-testid="post-syndication-panel">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={syndicate}
              onChange={(e) => setSyndicate(e.target.checked)}
              className="size-4 rounded border-border accent-primary cursor-pointer"
              data-testid="post-syndicate-checkbox"
            />
            <div className="flex items-center gap-2">
              <Share2 className="size-3.5 text-brand-link" />
              <span className="text-xs font-semibold">
                Save cross-post target channels
              </span>
            </div>
          </label>
          <p className="mt-1 pl-6.5 text-micro text-muted-foreground">
            Marks this post for connected channel webhooks when configured.{" "}
            <Link href="/settings/connections" className="font-semibold text-brand-link hover:underline">
              Manage connections in Settings →
            </Link>
          </p>
          {syndicate && (
            <div className="mt-3 flex flex-wrap items-center gap-2 pl-6.5" data-testid="syndication-platform-toggles">
              {[
                { id: "youtube", label: "YouTube" },
                { id: "instagram", label: "Instagram" },
                { id: "facebook", label: "Facebook" },
                { id: "tiktok", label: "TikTok" },
              ].map((plat) => {
                const active = platforms.includes(plat.id);
                return (
                  <button
                    key={plat.id}
                    type="button"
                    onClick={() => {
                      setPlatforms((prev) =>
                        prev.includes(plat.id)
                          ? prev.filter((p) => p !== plat.id)
                          : [...prev, plat.id]
                      );
                    }}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-micro font-medium transition",
                      active
                        ? "border-primary/40 bg-primary/15 text-brand-link"
                        : "border-border/60 bg-muted/30 text-muted-foreground hover:bg-muted/50"
                    )}
                  >
                    {active ? `✓ ${plat.label}` : `+ ${plat.label}`}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {onSwitchToListing && !isEditing && (
        <div className="flex items-center justify-between rounded-xl border border-dashed border-border/80 bg-muted/15 p-2.5">
          <div className="flex items-center gap-2">
            <span className="grid size-6 place-items-center rounded-lg bg-primary/15 text-brand-link text-xs">
              🏷️
            </span>
            <span className="text-xs text-muted-foreground">
              Selling or reserving an animal?
            </span>
          </div>
          <button
            type="button"
            onClick={onSwitchToListing}
            className="text-xs font-semibold text-brand-link hover:underline"
          >
            Switch to seller mode →
          </button>
        </div>
      )}

      {err && <p className="text-destructive text-sm">{err}</p>}
      <Button type="submit" disabled={busy || disabled} data-testid="post-submit">
        {isEditing ? tc("saveChanges") : t("submitPost")}
      </Button>
    </form>
  );
}
