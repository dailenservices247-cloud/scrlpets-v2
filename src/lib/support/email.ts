import { resolveCanonicalSiteOrigin } from "@/lib/security/site-origin";

/**
 * Support confirmation email — Resend.
 *
 * NOT configured. There is no Resend account, key, or verified sending domain
 * in this repo; A.7's migration comment claimed the confirmation "rides the
 * existing Resend wiring at the app layer" and no such wiring existed. So this
 * follows the Stripe Identity precedent (lib/verification/stripe-identity.ts):
 * report `not_configured` honestly, let the surface SAY nothing was sent, and
 * keep the send path exercised the moment RESEND_API_KEY appears.
 *
 * Raw fetch, not the `resend` SDK — one POST does not earn a dependency.
 */
export type SupportEmailResult = { sent: boolean };

/** Both halves are required: a key with no verified sender cannot deliver. */
export function isSupportEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.SUPPORT_FROM_EMAIL);
}

export async function sendSupportConfirmation(ticket: {
  reference: string;
  name: string;
  email: string;
  subject: string;
}): Promise<SupportEmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.SUPPORT_FROM_EMAIL;
  if (!key || !from) return { sent: false };

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [ticket.email],
        subject: `Scrlpets support — ${ticket.reference}`,
        // Plain text only: no template, no tracking pixel, nothing to render.
        text: [
          `Hi ${ticket.name},`,
          "",
          `We have your message: "${ticket.subject}"`,
          `Your reference is ${ticket.reference}.`,
          "",
          "A person reads every ticket. We do not promise a response time,",
          "and this address does not accept replies — send anything further",
          "through the support form.",
          "",
          "— Scrlpets",
        ].join("\n"),
      }),
    });
    return { sent: response.ok };
  } catch {
    // A failed confirmation must never fail the ticket that is already saved.
    return { sent: false };
  }
}

export type TransactionalEmailParams = {
  toEmail: string;
  subject: string;
  headline: string;
  bodyLines: string[];
  ctaUrl?: string;
  ctaText?: string;
};

/**
 * Universal transactional email sender via Resend.
 * Gracefully silent if RESEND_API_KEY is unset in environment.
 */
export async function sendTransactionalNotification({
  toEmail,
  subject,
  headline,
  bodyLines,
  ctaUrl,
  ctaText,
}: TransactionalEmailParams): Promise<{ sent: boolean }> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.SUPPORT_FROM_EMAIL || "notifications@scrlpets.com";
  if (!key || !toEmail) return { sent: false };

  try {
    const textLines = [
      headline,
      "",
      ...bodyLines,
      "",
      ctaUrl && ctaText ? `${ctaText}: ${ctaUrl}` : "",
      "",
      "— The Scrlpets Team",
    ].filter(Boolean);

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [toEmail],
        subject,
        text: textLines.join("\n"),
      }),
    });
    return { sent: response.ok };
  } catch {
    return { sent: false };
  }
}

export type NotificationPreferenceCategory =
  | "orders"
  | "messages"
  | "milestones"
  | "packActivity";

export type UserNotificationEmailInput =
  | Omit<TransactionalEmailParams, "toEmail">
  | {
      subject: string;
      heading: string;
      body: string | string[];
      actionLabel?: string;
      actionPath?: string;
    };

/** Looks up user email via service-role auth admin, checks notification_preferences, and sends notification. */
export async function sendNotificationToUser(
  userId: string,
  emailParams: UserNotificationEmailInput,
  category: NotificationPreferenceCategory = "orders",
): Promise<{ sent: boolean }> {
  try {
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!serviceKey || !url) return { sent: false };

    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (category !== "orders") {
      const { data: prefs } = await supabase
        .from("notification_preferences")
        .select("messages,milestones,pack_activity,email_enabled")
        .eq("profile_id", userId)
        .maybeSingle();

      if (prefs) {
        const p = prefs as {
          messages?: boolean;
          milestones?: boolean;
          pack_activity?: boolean;
          email_enabled?: boolean;
        };
        if (p.email_enabled === false) return { sent: false };
        if (category === "messages" && p.messages === false) return { sent: false };
        if (category === "milestones" && p.milestones === false) return { sent: false };
        if (category === "packActivity" && p.pack_activity === false) return { sent: false };
      }
    }

    const { data: { user }, error } = await supabase.auth.admin.getUserById(userId);

    if (error || !user?.email) return { sent: false };

    const normalized: Omit<TransactionalEmailParams, "toEmail"> =
      "headline" in emailParams
        ? emailParams
        : {
            subject: emailParams.subject,
            headline: emailParams.heading,
            bodyLines: Array.isArray(emailParams.body) ? emailParams.body : [emailParams.body],
            ctaText: emailParams.actionLabel,
            ctaUrl: emailParams.actionPath
              ? emailParams.actionPath.startsWith("/")
                ? `${resolveCanonicalSiteOrigin()}${emailParams.actionPath}`
                : emailParams.actionPath
              : undefined,
          };

    return await sendTransactionalNotification({
      ...normalized,
      toEmail: user.email,
    });
  } catch {
    return { sent: false };
  }
}
