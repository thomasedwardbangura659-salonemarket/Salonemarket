"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";
import PasswordField from "./PasswordField";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isValidEmail } from "@/lib/validation";

function loginErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "Email or password is incorrect.";
  }
  if (lower.includes("email not confirmed")) {
    return "Your email is not confirmed yet. Check your inbox for the confirmation link.";
  }
  if (lower.includes("too many requests") || lower.includes("rate limit")) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (lower.includes("invalid email")) {
    return "Enter a valid email address.";
  }
  return "We could not sign you in. Please try again.";
}

export default function LoginForm({
  nextPath,
  initialError,
  initialSuccess,
}: {
  nextPath: string;
  initialError?: string;
  initialSuccess?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [email, setEmail] = useState("");
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    setEmail(submittedEmail);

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
      const { data: signInData, error: signInError } =
        await supabase.auth.signInWithPassword({
          email: submittedEmail,
          password,
        });

      if (signInError) {
        setNeedsConfirmation(
          signInError.message.toLowerCase().includes("email not confirmed")
        );
        setError(loginErrorMessage(signInError.message));
        return;
      }

      let destination = nextPath;
      const signedInUser = signInData.user;
      if (signedInUser && nextPath === "/account") {
        try {
          const { data: sellerProfile } = await supabase
            .from("seller_profiles")
            .select("user_id")
            .eq("user_id", signedInUser.id)
            .maybeSingle();
          if (sellerProfile) destination = "/account/my-listings/new";
        } catch {
          // Fall back to the normal account page if the seller check fails.
        }
      }

      router.replace(destination);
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
    if (!supabase || !email) return;

    setResending(true);
    setResendMessage(null);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        },
      });
      setResendMessage(
        resendError
          ? "We could not resend the email yet. Please wait a moment and try again."
          : "A new confirmation email has been sent. Check your inbox."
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
    <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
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
        defaultValue={email}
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

      {needsConfirmation && email ? (
        <div className="rounded-lg border border-border bg-gray-50 p-3 text-sm">
          <p className="text-muted">Still waiting for the confirmation email?</p>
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
        By signing in, you agree to CTMarket&apos;s{" "}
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
        New to CTMarket?{" "}
        <Link
          href={`/register?next=${encodeURIComponent(nextPath)}`}
          className="font-semibold text-primary-text hover:text-primary-text-hover"
        >
          Create an account
        </Link>
      </p>
    </form>
  );
}
