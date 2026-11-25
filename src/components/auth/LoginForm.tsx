"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { Eye, EyeOff, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  authErrorKey,
  isUnknownAccountOtp,
  type AuthErrorKey,
  type AuthNoticeKey,
} from "@/lib/auth/errors";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password";
import { signUpWithPassword } from "@/lib/auth/signup";
import { capture } from "@/lib/analytics";
import { FUNNEL_EVENTS } from "@/lib/analytics/events";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";
import { authSubmitBlocked, captchaEnabled } from "@/lib/auth/captcha";

type Mode = "signin" | "signup";

const SAVED_LOGIN_EMAIL_KEY = "scrlpets_saved_login_email";
const SAVED_LOGIN_EVENT = "scrlpets:saved-login";

function subscribeSavedEmail(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(SAVED_LOGIN_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SAVED_LOGIN_EVENT, callback);
  };
}

function getSavedEmailSnapshot(): string | null {
  try {
    const stored = localStorage.getItem(SAVED_LOGIN_EMAIL_KEY);
    return stored && stored.trim() ? stored.trim() : null;
  } catch {
    return null;
  }
}

function getSavedEmailServerSnapshot(): string | null {
  return null;
}

export function LoginForm({
  currentUserEmail = null,
  nextPath,
  initialError,
  notice,
  initialMode = "signin",
  referralCode = null,
}: {
  currentUserEmail?: string | null;
  nextPath: string;
  initialError?: AuthErrorKey | null;
  notice?: AuthNoticeKey | null;
  initialMode?: Mode;
  referralCode?: string | null;
}) {
  const t = useTranslations("auth");
  const supabase = createClient();

  function navigateAfterAuth(destination: string) {
    const safeTarget =
      destination.startsWith("/") && !destination.startsWith("//") ? destination : "/";
    window.location.assign(safeTarget);
  }
  // null until the widget produces one, and null forever when CAPTCHA is off.
  // Supabase ignores the field entirely until it is enabled dashboard-side.
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  // Bumped after every auth call, because Supabase spends the token verifying
  // it. Without this, the second attempt on one page load fails as `unknown`.
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const savedEmail = useSyncExternalStore(
    subscribeSavedEmail,
    getSavedEmailSnapshot,
    getSavedEmailServerSnapshot,
  );
  const [rememberEmail, setRememberEmail] = useState(true);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<AuthErrorKey | null>(initialError ?? null);
  const [busy, setBusy] = useState(false);
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [resent, setResent] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");

  function persistRememberedEmail(targetEmail: string) {
    try {
      const trimmed = targetEmail.trim();
      if (rememberEmail && trimmed) {
        localStorage.setItem(SAVED_LOGIN_EMAIL_KEY, trimmed);
      } else if (!rememberEmail) {
        localStorage.removeItem(SAVED_LOGIN_EMAIL_KEY);
      }
      window.dispatchEvent(new Event(SAVED_LOGIN_EVENT));
    } catch {
      // Ignore storage restrictions.
    }
  }

  function forgetSavedEmail() {
    try {
      localStorage.removeItem(SAVED_LOGIN_EMAIL_KEY);
      window.dispatchEvent(new Event(SAVED_LOGIN_EVENT));
    } catch {
      // Ignore storage restrictions.
    }
  }

  /**
   * Supabase redeems the Turnstile token while verifying the request — before
   * it looks at any credential — so the token is spent whatever the outcome.
   * Clearing state as well as resetting the widget matters on the paths that
   * swap screens: the old widget unmounts before its reset effect can run, so
   * without this the next screen briefly holds a spent token and offers a
   * button that cannot succeed.
   */
  function spendCaptchaToken() {
    setCaptchaToken(null);
    setCaptchaNonce((n) => n + 1);
  }

  function callbackUrl(destination = nextPath) {
    const callback = new URL("/auth/callback", location.origin);
    callback.searchParams.set("next", destination);
    // OAuth cannot carry signup metadata, so the invite code rides the
    // callback URL; the callback route claims it once a session exists.
    if (referralCode) callback.searchParams.set("ref", referralCode);
    return callback.toString();
  }

  async function submitEmail(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);

    if (mode === "signup") {
      // Signup runs in a server action: the password rule and the age gate are
      // decided there, where a scripted client cannot skip them.
      const fd = new FormData();
      fd.set("email", email);
      fd.set("password", password);
      fd.set("ageConfirmed", String(ageConfirmed));
      fd.set("nextPath", nextPath);
      if (referralCode) fd.set("referralCode", referralCode);
      // Signup verifies server-side, so the token has to make the trip.
      if (captchaToken) fd.set("captchaToken", captchaToken);
      const result = await signUpWithPassword(fd);
      setBusy(false);
      spendCaptchaToken();
      if (result.status === "error") {
        setError(result.error);
        return;
      }
      if (result.status === "already_registered") {
        setMode("signin");
        setError("already_registered");
        return;
      }
      // Fired BEFORE the verify/session split, because both remaining outcomes
      // created an account: `verify` is awaiting email confirmation and the
      // fallthrough already has a session. Counting only the session path would
      // undercount every signup that needs confirmation — the common path while
      // SMTP is unconfigured. capture() is a no-op without consent, and it runs
      // before any navigation so an unload cannot lose it.
      capture(FUNNEL_EVENTS.signupCompleted, {
        needsVerification: result.status === "verify",
      });
      persistRememberedEmail(email);
      if (result.status === "verify") {
        setAwaitingVerification(true);
        return;
      }
      // Session already set by the action. A brand-new account answers the
      // interests screen before it goes anywhere else; the confirmation-email
      // path reaches the same screen through the callback's `next`.
      navigateAfterAuth(`/onboarding?next=${encodeURIComponent(nextPath)}`);
      return;
    }

    // The lockout is checked BEFORE the attempt so a locked account is told
    // the truth instead of a "wrong password" no retry can fix.
    //
    // ponytail: the check is a client call to a SECURITY DEFINER function, so
    // a scripted client can skip it and keep guessing — Supabase's own
    // per-IP sign-in rate limit is the backstop there. Closing that gap means
    // proxying sign-in through a server action or an auth hook; the counter
    // this reads is already server-owned and would not change.
    const { data: locked } = await supabase.rpc("is_locked_out", {
      target_email: email,
    });
    if (locked) {
      setBusy(false);
      setError("locked_out");
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: captchaToken ?? undefined },
    });
    setBusy(false);
    spendCaptchaToken();
    if (signInError) {
      const key = authErrorKey(signInError.message);
      // Unconfirmed accounts get the pending/resend screen, not a dead end —
      // and no failure is recorded, because their password was not the problem.
      if (key === "email_not_confirmed") {
        setAwaitingVerification(true);
        return;
      }
      if (key === "invalid_credentials") {
        await supabase.rpc("record_login_failure", { target_email: email });
        // That failure may be the one that trips the lock. Say so now rather
        // than after another wasted attempt.
        const { data: nowLocked } = await supabase.rpc("is_locked_out", {
          target_email: email,
        });
        setError(nowLocked ? "locked_out" : key);
        return;
      }
      setError(key);
      return;
    }
    // A good login un-sticks the counter.
    await supabase.rpc("clear_login_failures", { target_email: email });
    persistRememberedEmail(email);
    capture(FUNNEL_EVENTS.signedIn, { method: "password" });

    navigateAfterAuth(nextPath);
  }

  async function resendVerification() {
    setError(null);
    setBusy(true);
    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email,
      // Same destination the signup action asked for, so a resent link does
      // not quietly skip the interests screen.
      options: {
        emailRedirectTo: callbackUrl(`/onboarding?next=${encodeURIComponent(nextPath)}`),
      },
    });
    setBusy(false);
    if (resendError) {
      setError(authErrorKey(resendError.message));
      return;
    }
    setResent(true);
  }

  /**
   * The way in for an account that has no password to get wrong — every Google
   * signup, and anyone who has simply forgotten which button they used.
   */
  async function sendEmailCode() {
    setError(null);
    setBusy(true);

    // The same lockout the password path respects. Owning the inbox is strong
    // proof, but it is not a reason to open a second door while the first is
    // still bolted — that is the decision Dailen made when he declined the
    // bypass.
    const { data: locked } = await supabase.rpc("is_locked_out", {
      target_email: email,
    });
    if (locked) {
      setBusy(false);
      setError("locked_out");
      return;
    }

    const { error: otpError } = await supabase.auth.signInWithOtp({
      email,
      options: {
        // Sign-in ONLY. This defaults to true, and left alone it would create
        // accounts here — walking straight past the 18+ gate and the password
        // rule, which live in the signup server action precisely because a
        // client cannot be trusted to apply them.
        shouldCreateUser: false,
        // CAPTCHA is enforced on production. Without this the whole feature
        // works locally and fails for every real user.
        captchaToken: captchaToken ?? undefined,
        // The same email also carries a link. Point it at the callback so a
        // click lands exactly where the typed code would have.
        emailRedirectTo: callbackUrl(),
      },
    });
    setBusy(false);
    spendCaptchaToken();
    // A refused unknown address is swallowed on purpose: see isUnknownAccountOtp.
    if (otpError && !isUnknownAccountOtp(otpError.message)) {
      setError(authErrorKey(otpError.message));
      return;
    }
    setCodeSent(true);
  }

  async function verifyEmailCode(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email,
      token: code.trim(),
      type: "email",
    });
    setBusy(false);
    if (verifyError) {
      const key = authErrorKey(verifyError.message);
      // authErrorKey turns anything mentioning "otp" or "expired" into
      // `link_expired`, whose copy talks about a link nobody clicked. A rate
      // limit is still a rate limit; everything else here is a bad code.
      setError(key === "rate_limited" ? key : "code_invalid");
      return;
    }
    await supabase.rpc("clear_login_failures", { target_email: email });
    persistRememberedEmail(email);
    capture(FUNNEL_EVENTS.signedIn, { method: "email_code" });
    navigateAfterAuth(nextPath);
  }

  async function signInOAuth(provider: "google" | "apple") {
    setError(null);
    setBusy(true);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: callbackUrl() },
    });
    if (oauthError) {
      setBusy(false);
      setError(authErrorKey(oauthError.message));
    }
  }

  if (currentUserEmail && mode === "signup") {
    return (
      <AuthShell>
        <section
          className="rounded-2xl border border-secondary/35 bg-secondary/10 p-6 text-center"
          role="status"
          data-testid="already-signed-in"
        >
          <h1 className="text-2xl font-semibold">Already signed in</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            You are currently signed in as <strong className="text-foreground">{currentUserEmail}</strong>.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            To create a brand-new account or sign up a new kennel, sign out first.
          </p>
          <form action="/auth/signout" method="post" className="mt-5">
            <Button
              className="min-h-11 w-full"
              type="submit"
              data-testid="signup-signout-btn"
            >
              Sign out & Create Account
            </Button>
          </form>
          <Link
            href={nextPath || "/"}
            className="mt-3 inline-block text-sm text-brand-link underline"
          >
            Continue as {currentUserEmail}
          </Link>
        </section>
      </AuthShell>
    );
  }

  if (codeSent) {
    return (
      <AuthShell>
        <section
          className="rounded-2xl border border-secondary/35 bg-secondary/10 p-5"
          role="status"
          data-testid="auth-code-sent"
        >
          <h1 className="text-center text-2xl font-semibold">{t("code.title")}</h1>
          {/* Says "if an account exists" whether or not one does. An address
              that gets a different screen is an address someone can test. */}
          <p className="mt-2 text-center text-sm leading-6 text-muted-foreground">
            {t("code.body", { email })}
          </p>
          <form onSubmit={verifyEmailCode} className="mt-5 flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("code.label")}
              <input
                className="min-h-11 rounded border border-input bg-transparent p-2 text-center text-lg tracking-[0.4em]"
                type="text"
                name="one-time-code"
                // The pair that makes iOS and Android offer the code straight
                // from the notification instead of making someone app-switch.
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]*"
                // The LENGTH is dashboard config (`mailer_otp_length`, 6 to
                // 10) and 8 on both projects today — never a number this page
                // gets to assume. Hold the longest Supabase can issue; submit
                // waits for its minimum.
                maxLength={10}
                required
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 10))
                }
              />
            </label>
            {error && <AuthError error={error} />}
            <Button
              className="min-h-11"
              type="submit"
              disabled={busy || code.length < 6}
              data-testid="auth-code-submit"
            >
              {busy ? t("working") : t("code.submit")}
            </Button>
          </form>
          <TurnstileWidget onToken={setCaptchaToken} resetKey={captchaNonce} />
          <Button
            className="mt-2 min-h-11 w-full"
            variant="ghost"
            data-testid="auth-code-resend"
            disabled={authSubmitBlocked(busy, captchaEnabled(), captchaToken)}
            onClick={sendEmailCode}
          >
            {t("code.resend")}
          </Button>
          <Button
            className="mt-2 min-h-11 w-full"
            variant="ghost"
            onClick={() => {
              setCodeSent(false);
              setCode("");
              setError(null);
            }}
          >
            {t("code.back")}
          </Button>
        </section>
      </AuthShell>
    );
  }

  if (awaitingVerification) {
    return (
      <AuthShell>
        <section className="rounded-2xl border border-secondary/35 bg-secondary/10 p-5 text-center" role="status">
          <h1 className="text-2xl font-semibold">{t("verify.title")}</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {t("verify.body", { email })}
          </p>
          {resent && <p className="mt-3 text-sm text-brand-link">{t("verify.resent")}</p>}
          {error && <AuthError error={error} />}
          <Button className="mt-5 min-h-11 w-full" disabled={busy} onClick={resendVerification}>
            {busy ? t("working") : t("verify.resend")}
          </Button>
          <Button
            className="mt-2 min-h-11 w-full"
            variant="ghost"
            onClick={() => {
              setAwaitingVerification(false);
              setMode("signin");
              setResent(false);
            }}
          >
            {t("verify.back")}
          </Button>
        </section>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="grid grid-cols-2 rounded-xl bg-muted/55 p-1" aria-label={t("modeLabel")}>
        {(["signin", "signup"] as const).map((value) => (
          <button
            key={value}
            type="button"
            data-testid={`auth-mode-${value}`}
            aria-pressed={mode === value}
            className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${
              mode === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
            }`}
            onClick={() => {
              setMode(value);
              setError(null);
            }}
          >
            {t(value === "signin" ? "signIn" : "createAccount")}
          </button>
        ))}
      </div>

      <h1 className="text-center text-2xl font-semibold">
        {t(mode === "signin" ? "welcomeBack" : "join")}
      </h1>
      <p className="text-center text-sm leading-6 text-muted-foreground">
        {t(mode === "signin" ? "signInBody" : "signUpBody")}
      </p>

      {notice && (
        <p className="rounded-xl border border-secondary/35 bg-secondary/10 p-3 text-sm" role="status">
          {t(`notices.${notice}`)}
        </p>
      )}

      {mode === "signin" && savedEmail && email !== savedEmail && (
        <div
          className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-card/60 p-3"
          data-testid="saved-login-card"
        >
          <button
            type="button"
            data-testid="saved-login-use"
            onClick={() => {
              setEmail(savedEmail);
              setError(null);
              requestAnimationFrame(() => passwordInputRef.current?.focus());
            }}
            className="flex min-h-11 flex-1 flex-col justify-center rounded-lg px-2 text-left transition hover:bg-muted/50"
          >
            <span className="text-micro font-semibold uppercase tracking-wide text-brand-link">
              Saved on this device
            </span>
            <span className="truncate text-sm font-medium text-foreground">{savedEmail}</span>
          </button>
          <button
            type="button"
            data-testid="saved-login-forget"
            aria-label="Forget saved account"
            onClick={forgetSavedEmail}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <form onSubmit={submitEmail} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("email")}
          <input
            className="min-h-11 rounded-xl border border-input bg-card/60 px-3 py-2 text-sm text-foreground focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-ring/40"
            type="email"
            name="email"
            autoComplete="email"
            required
            inputMode="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="auth-password-input" className="text-sm font-medium">
            {t("password")}
          </label>
          <div className="relative flex items-center">
            <input
              id="auth-password-input"
              ref={passwordInputRef}
              className="min-h-11 w-full rounded-xl border border-input bg-card/60 px-3 py-2 pr-12 text-sm text-foreground focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-ring/40"
              type={showPassword ? "text" : "password"}
              name="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              required
              minLength={mode === "signup" ? PASSWORD_MIN_LENGTH : undefined}
              aria-describedby={mode === "signup" ? "password-rule" : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              data-testid="toggle-password-visibility"
              aria-label={showPassword ? "Hide characters" : "Reveal characters"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-0 grid size-11 place-items-center rounded-r-xl text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </div>
        </div>
        {/* Stated before submitting, not discovered afterwards. The server
            action enforces exactly this sentence. */}
        {mode === "signup" && (
          <div className="space-y-1.5">
            <p id="password-rule" className="text-xs leading-5 text-muted-foreground" data-testid="password-rule">
              {t("passwordRule")}
            </p>
            {password.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-0.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-micro font-medium ${
                    password.length >= PASSWORD_MIN_LENGTH
                      ? "bg-secondary/20 text-brand-spine"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {password.length >= PASSWORD_MIN_LENGTH ? "✓" : "○"} 8+ chars
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-micro font-medium ${
                    /\p{L}/u.test(password)
                      ? "bg-secondary/20 text-brand-spine"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {/\p{L}/u.test(password) ? "✓" : "○"} 1 letter
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-micro font-medium ${
                    /\d/.test(password)
                      ? "bg-secondary/20 text-brand-spine"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {/\d/.test(password) ? "✓" : "○"} 1 number
                </span>
              </div>
            )}
          </div>
        )}
        {mode === "signup" && (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              name="age-confirmation"
              data-testid="age-confirmation"
              required
              className="size-5 shrink-0 accent-primary"
              checked={ageConfirmed}
              onChange={(event) => setAgeConfirmed(event.target.checked)}
            />
            {t("ageConfirmation")}
          </label>
        )}
        {mode === "signin" && (
          <label className="flex min-h-11 items-center gap-3 text-sm text-muted-foreground">
            <input
              type="checkbox"
              name="remember-email"
              data-testid="auth-remember-email"
              className="size-5 shrink-0 accent-primary"
              checked={rememberEmail}
              onChange={(event) => setRememberEmail(event.target.checked)}
            />
            <span>Remember email on this device</span>
          </label>
        )}
        {error && <AuthError error={error} />}
        <TurnstileWidget onToken={setCaptchaToken} resetKey={captchaNonce} />
        <Button
          className="min-h-11"
          type="submit"
          // Submitting before the challenge resolves fails as a credential
          // error, which reads as "wrong password" to the person typing.
          disabled={authSubmitBlocked(busy, captchaEnabled(), captchaToken)}
          data-testid="auth-submit"
        >
          {busy ? t("working") : t(mode === "signin" ? "signIn" : "createAccount")}
        </Button>
      </form>

      {mode === "signin" && (
        <>
          <Link
            href="/forgot-password"
            className="text-center text-sm text-brand-link underline"
          >
            {t("forgot")}
          </Link>
          {/* Sign-in only. Creating an account still goes through the server
              action, where the 18+ gate and the password rule are decided. */}
          <Button
            className="min-h-11"
            variant="secondary"
            type="button"
            data-testid="auth-email-code"
            disabled={
              authSubmitBlocked(busy, captchaEnabled(), captchaToken) ||
              email.trim() === ""
            }
            onClick={sendEmailCode}
          >
            {t("emailCode")}
          </Button>
        </>
      )}

      <div className="space-y-2 pt-1">
        <p className="text-center text-micro text-muted-foreground" data-testid="oauth-age-notice">
          By continuing with Google or Apple, you confirm you are at least 18 years old.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button
            className="min-h-11 rounded-xl"
            variant="secondary"
            type="button"
            disabled={busy}
            onClick={() => signInOAuth("google")}
            data-testid="auth-google"
          >
            {t("google")}
          </Button>
          <Button
            className="min-h-11 rounded-xl"
            variant="secondary"
            type="button"
            disabled={busy}
            onClick={() => signInOAuth("apple")}
            data-testid="auth-apple"
          >
            {t("apple")}
          </Button>
        </div>
      </div>

      <p className="text-center text-xs leading-5 text-muted-foreground">
        {t.rich("legal", {
          terms: (chunks) => (
            <Link href="/terms" className="text-brand-link underline">
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link href="/privacy" className="text-brand-link underline">
              {chunks}
            </Link>
          ),
        })}
      </p>
    </AuthShell>
  );
}

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-md flex-col gap-4 p-6 outline-none">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/scrlpets-mark-full.png"
        alt="Scrlpets"
        width={560}
        height={560}
        className="mx-auto w-56 max-w-full rounded-3xl"
        data-testid="login-mark"
      />
      {children}
    </main>
  );
}

function AuthError({ error }: { error: AuthErrorKey }) {
  const t = useTranslations("auth");
  return (
    <p
      className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
      role="alert"
      data-testid="auth-error"
      // The KEY, not the copy: a test can then assert which refusal happened
      // without pinning the wording of a translated sentence.
      data-error={error}
    >
      {t(`errors.${error}`)}
    </p>
  );
}
