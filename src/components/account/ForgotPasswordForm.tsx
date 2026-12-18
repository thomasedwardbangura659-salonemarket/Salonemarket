"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isValidEmail } from "@/lib/validation";

export default function ForgotPasswordForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured in this environment.");
      return;
    }

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    if (!isValidEmail(email)) {
      setError("Enter a valid email address.");
      return;
    }

    setPending(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email,
        {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
        }
      );

      if (resetError) {
        const lower = resetError.message.toLowerCase();
        if (lower.includes("too many requests") || lower.includes("rate limit")) {
          setError("Too many attempts. Please wait a moment and try again.");
        } else {
          setError("We could not send the reset email. Please try again.");
        }
        return;
      }

      setSentTo(email);
    } catch {
      setError(
        "We could not reach the authentication service. Check your connection and try again."
      );
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    return (
      <div className="mt-6 space-y-4">
        <FormAlert tone="success">
          If an account exists for{" "}
          <span className="font-semibold">{sentTo}</span>, a password reset link
          is on its way. Open the link to choose a new password.
        </FormAlert>
        <p className="text-xs leading-relaxed text-muted">
          The link may take a minute to arrive. Check your spam folder if you do
          not see it.
        </p>
        <Link
          href="/login"
          className="flex w-full items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}

      <FormField
        label="Email address"
        name="email"
        type="email"
        autoComplete="email"
        required
        hint="We will send a reset link to the email address on your account."
      />

      <button
        type="submit"
        disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Sending…
          </>
        ) : (
          "Send reset link"
        )}
      </button>

      <p className="text-center text-sm text-muted">
        Remembered your password?{" "}
        <Link
          href="/login"
          className="font-semibold text-primary-text hover:text-primary-text-hover"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
