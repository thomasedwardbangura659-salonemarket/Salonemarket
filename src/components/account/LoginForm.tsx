"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";
import PasswordField from "./PasswordField";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  authEmailRedirectUrl,
  registerReturnHref,
  type AuthLinkErrorKind,
} from "@/lib/auth-return";
import { isValidEmail } from "@/lib/validation";

function loginErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "Email or password is incorrect.";
  }
  if (
    lower.includes("email not confirmed") ||
    lower.includes("email_not_confirmed")
  ) {
    return "You must verify your email before signing in. Check your inbox for the confirmation link, or resend it below.";
  }
  if (
    lower.includes("too many requests") ||
    lower.includes("rate limit") ||
    lower.includes("over_request_rate_limit")
  ) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (lower.includes("invalid email")) {
    return "Enter a valid email address.";
  }
  return "We could not sign you in. Please try again.";
}

function resendErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes("too many") ||
    lower.includes("rate limit") ||
    lower.includes("over_email_send_rate_limit")
  ) {
    return "Too many email requests. Please wait a moment and try again.";
  }
  return "We could not resend the email yet. Please wait a moment and try again.";
}

export default function LoginForm({
  nextPath,
  initialError,
  initialErrorKind,
  initialSuccess,
}: {
  nextPath: string;
  initialError?: string;
  initialErrorKind?: AuthLinkErrorKind | null;
  initialSuccess?: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const linkError = Boolean(initialErrorKind);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    setResendMessage(null);
    setNeedsConfirmation(false);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured in this environment.");
      return;
    }

    const formData = new FormData(event.currentTarget);
    const submittedEmail = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    if (!isValidEmail(submittedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }

    setPending(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
          email: submittedEmail,
          password,
        });

      if (signInError) {
        const lower = signInError.message.toLowerCase();
        setNeedsConfirmation(
          lower.includes("email not confirmed") ||
            lower.includes("email_not_confirmed")
        );
        setError(loginErrorMessage(signInError.message));
        return;
      }

      router.replace(nextPath);
      router.refresh();
    } catch {
      setError(
        "We could not reach the authentication service. Check your connection and try again."
      );
    } finally {
      setPending(false);
    }
  }

  async function handleResend() {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || resending) return;
    const form = formRef.current;
    const targetEmail = form
      ? String(new FormData(form).get("email") ?? "").trim()
      : "";
    if (!isValidEmail(targetEmail)) {
      setResendMessage(
        "Enter the email address you registered with to resend the confirmation link."
      );
      return;
    }

    setResending(true);
    setResendMessage(null);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: targetEmail,
        options: {
          emailRedirectTo: authEmailRedirectUrl(
            window.location.origin,
            nextPath
          ),
        },
      });
      setResendMessage(
        resendError
          ? resendErrorMessage(resendError.message)
          : "If this email is awaiting confirmation, a new confirmation email has been sent. Check your inbox and spam folder."
      );
    } catch {
      setResendMessage(
        "We could not reach the email service. Check your connection and try again."
      );
    } finally {
      setResending(false);
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className="mt-6 space-y-4"
      noValidate
    >
      {initialSuccess ? (
        <FormAlert tone="success">{initialSuccess}</FormAlert>
      ) : null}
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}

      <FormField
        label="Email address"
        name="email"
        type="email"
        autoComplete="email"
        required
      />
      <PasswordField
        label="Password"
        name="password"
        autoComplete="current-password"
        required
      />

      <button
        type="submit"
        disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Signing in…
          </>
        ) : (
          "Sign in"
        )}
      </button>

      {needsConfirmation || linkError ? (
        <div className="rounded-lg border border-border bg-gray-50 p-3 text-sm">
          <p className="text-muted">
            {needsConfirmation || initialErrorKind === "expired"
              ? "Need a new confirmation link? Enter the email address you registered with, then resend it."
              : "Still waiting for the confirmation email? Enter your email address and resend it."}
          </p>
          <button
            type="button"
            onClick={handleResend}
            disabled={resending}
            className="mt-1 font-semibold text-primary-text hover:text-primary-text-hover disabled:opacity-60"
          >
            {resending ? "Sending…" : "Resend confirmation email"}
          </button>
          {resendMessage ? (
            <p className="mt-2 text-xs text-muted">{resendMessage}</p>
          ) : null}
        </div>
      ) : null}

      <p className="text-center text-xs leading-relaxed text-muted">
        <Link
          href="/forgot-password"
          className="font-semibold text-primary-text hover:text-primary-text-hover"
        >
          Forgot your password?
        </Link>
      </p>

      <p className="text-center text-xs leading-relaxed text-muted">
        By signing in, you agree to CITYMarket&apos;s{" "}
        <Link
          href="/terms"
          className="font-semibold text-primary-text underline-offset-2 hover:text-primary-text-hover hover:underline"
        >
          Terms &amp; Conditions
        </Link>{" "}
        and{" "}
        <Link
          href="/privacy"
          className="font-semibold text-primary-text underline-offset-2 hover:text-primary-text-hover hover:underline"
        >
          Privacy Policy
        </Link>
        .
      </p>

      <p className="text-center text-sm text-muted">
        New to CITYMarket?{" "}
        <Link
          href={
            nextPath === "/sell" || nextPath.startsWith("/account/seller") || nextPath.startsWith("/account/my-listings")
              ? `/register?type=seller&next=${encodeURIComponent("/account/my-listings/new")}`
              : registerReturnHref(nextPath)
          }
          className="font-semibold text-primary-text hover:text-primary-text-hover"
        >
          Create an account
        </Link>
      </p>
    </form>
  );
}
