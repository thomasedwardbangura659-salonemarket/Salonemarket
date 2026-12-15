"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormAlert } from "./FormAlert";
import PasswordField from "./PasswordField";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { validatePassword } from "@/lib/validation";

export default function ResetPasswordForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured in this environment.");
      return;
    }

    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");

    const errors: Record<string, string> = {};
    const passwordError = validatePassword(password);
    if (passwordError) errors.password = passwordError;
    if (confirmPassword !== password) {
      errors.confirmPassword = "Passwords do not match.";
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError("Please correct the highlighted fields.");
      return;
    }

    setPending(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });

      if (updateError) {
        const lower = updateError.message.toLowerCase();
        if (
          lower.includes("session") ||
          lower.includes("expired") ||
          lower.includes("not authenticated") ||
          lower.includes("jwt")
        ) {
          setError(
            "Your reset link has expired or is no longer valid. Request a new password reset link."
          );
        } else if (lower.includes("same") || lower.includes("different")) {
          setError("Choose a password you have not used for this account.");
        } else if (lower.includes("password")) {
          setError(
            "That password was not accepted. Use at least 8 characters."
          );
        } else {
          setError("We could not update your password. Please try again.");
        }
        return;
      }

      try {
        await supabase.auth.signOut();
      } catch {
        // The password is already updated; continuing to sign-in is still safe.
      }
      router.replace("/login?reset=1");
      router.refresh();
    } catch {
      setError(
        "We could not reach the authentication service. Check your connection and try again."
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}

      <PasswordField
        label="New password"
        name="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="At least 8 characters."
        error={fieldErrors.password}
      />
      <PasswordField
        label="Confirm new password"
        name="confirmPassword"
        autoComplete="new-password"
        required
        error={fieldErrors.confirmPassword}
      />

      <button
        type="submit"
        disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Updating…
          </>
        ) : (
          "Update password"
        )}
      </button>

      <p className="text-center text-sm text-muted">
        <a
          href="/login"
          className="font-semibold text-primary hover:text-primary-dark"
        >
          Back to sign in
        </a>
      </p>
    </form>
  );
}
