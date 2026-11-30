"use server";

import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { fetchWithTimeout } from "@/lib/supabase/fetch";
import { owesSecondFactor } from "./second-factor";
import { authErrorKey, type AuthErrorKey } from "./errors";

function getServiceAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createServiceClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchWithTimeout },
  });
}

export type ServerSignInResult =
  | { ok: true; requiresMfa: boolean }
  | { ok: false; awaitingVerification?: boolean; error: AuthErrorKey };

export async function checkEmailLockout(email: string): Promise<boolean> {
  const clean = email.trim().toLowerCase();
  if (!clean) return false;
  const admin = getServiceAdminClient();
  if (!admin) return false;
  try {
    const { data } = await admin.rpc("is_locked_out", { target_email: clean });
    return data === true;
  } catch {
    return false;
  }
}

export async function clearEmailLockout(fallbackEmail?: string): Promise<void> {
  const admin = getServiceAdminClient();
  if (!admin) return;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const targetEmail = (user?.email ?? fallbackEmail ?? "").trim().toLowerCase();
    if (!targetEmail || !user) return;
    await admin.rpc("clear_login_failures", { target_email: targetEmail });
  } catch {
    // Best-effort counter cleanup should not fail an already-verified sign-in.
  }
}

export async function signInWithLockoutGuard(input: {
  email: string;
  password: string;
  captchaToken?: string | null;
}): Promise<ServerSignInResult> {
  const email = input.email.trim();
  const normalizedEmail = email.toLowerCase();
  if (!email || !input.password) {
    return { ok: false, error: "unknown" };
  }

  const admin = getServiceAdminClient();
  if (admin) {
    try {
      const { data: locked } = await admin.rpc("is_locked_out", {
        target_email: normalizedEmail,
      });
      if (locked === true) {
        return { ok: false, error: "locked_out" };
      }
    } catch {
      // Fall through to Supabase auth + rate limits if lockout check transiently fails.
    }
  }

  const supabase = await createClient();
  const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password: input.password,
    options: { captchaToken: input.captchaToken ?? undefined },
  });

  if (signInError) {
    const key = authErrorKey(signInError.message);
    if (key === "email_not_confirmed") {
      return { ok: false, awaitingVerification: true, error: key };
    }
    if (key === "invalid_credentials" && admin) {
      try {
        await admin.rpc("record_login_failure", { target_email: normalizedEmail });
        const { data: nowLocked } = await admin.rpc("is_locked_out", {
          target_email: normalizedEmail,
        });
        return { ok: false, error: nowLocked === true ? "locked_out" : key };
      } catch {
        return { ok: false, error: key };
      }
    }
    return { ok: false, error: key };
  }

  if (admin) {
    try {
      await admin.rpc("clear_login_failures", { target_email: normalizedEmail });
    } catch {
      // Best-effort clear; keep signed-in session active.
    }
  }

  const requiresMfa = owesSecondFactor(
    signInData.user?.factors,
    signInData.session?.access_token,
  );

  return { ok: true, requiresMfa };
}
