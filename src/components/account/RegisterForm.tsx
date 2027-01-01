"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";
import PasswordField from "./PasswordField";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isProductReturnPath } from "@/lib/auth-return";
import type { MarketplaceDistrict } from "@/lib/marketplace";
import {
  isValidEmail,
  isValidPhone,
  validateFullName,
  validatePassword,
} from "@/lib/validation";

function signUpErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("already registered")) {
    return "We could not create a new account with this email. Try signing in instead, or use a different email address.";
  }
  if (lower.includes("signups not allowed") || lower.includes("signup is disabled")) {
    return "New registrations are temporarily closed. Please try again later.";
  }
  if (lower.includes("too many requests") || lower.includes("rate limit")) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (
    lower.includes("invalid email") ||
    (lower.includes("email") && lower.includes("is invalid"))
  ) {
    return "Enter a valid email address.";
  }
  if (lower.includes("password")) {
    return "That password was not accepted. Use at least 8 characters.";
  }
  return "We could not create your account. Please try again.";
}

export default function RegisterForm({
  nextPath,
  initialError,
  sellerMode = false,
  districts = [],
}: {
  nextPath: string;
  initialError?: string;
  sellerMode?: boolean;
  districts?: Pick<MarketplaceDistrict, "slug" | "name">[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const accountType = sellerMode ? "seller" : "customer";
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [accountMayExist, setAccountMayExist] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setResendMessage(null);
    setAccountMayExist(false);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured in this environment.");
      return;
    }

    const formData = new FormData(event.currentTarget);
    const fullName = String(formData.get("fullName") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim();
    const phone = String(formData.get("phone") ?? "").trim();
    const district = String(formData.get("district") ?? "").trim();
    const area = String(formData.get("area") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");

    const errors: Record<string, string> = {};
    const nameError = validateFullName(fullName);
    if (nameError) errors.fullName = nameError;
    if (!isValidEmail(email)) errors.email = "Enter a valid email address.";
    if ((sellerMode && !phone) || (phone && !isValidPhone(phone))) {
      errors.phone = "Enter a valid WhatsApp number, for example +232 76 123 456.";
    }
    if (sellerMode && !district) errors.district = "Select your district.";
    if (sellerMode && (area.length < 2 || area.length > 80)) {
      errors.area = "Enter your area or community (2 to 80 characters).";
    }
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
      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
          data: {
            full_name: fullName,
            phone,
            account_type: accountType,
            district_slug: sellerMode ? district : null,
            area: sellerMode ? area : null,
          },
        },
      });

      if (signUpError) {
        setError(signUpErrorMessage(signUpError.message));
        return;
      }

      if (data.user && (!data.user.identities || data.user.identities.length === 0)) {
        // Supabase returns an obfuscated user for existing emails. Keep the
        // neutral confirmation screen instead of confirming that the account
        // exists, which would enable email enumeration.
        setSubmittedEmail(email);
        setAccountMayExist(true);
        setAwaitingConfirmation(true);
        return;
      }

      setSubmittedEmail(email);

      if (data.session) {
        router.replace(
          accountType === "seller" ? "/account/my-listings/new" : nextPath
        );
        router.refresh();
        return;
      }

      setAwaitingConfirmation(true);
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
    if (!supabase || !submittedEmail) return;

    setResending(true);
    setResendMessage(null);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: submittedEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        },
      });
      setResendMessage(
        resendError
          ? "We could not resend the email yet. Please wait a moment and try again."
          : "A new confirmation email has been sent."
      );
    } catch {
      setResendMessage(
        "We could not reach the email service. Check your connection and try again."
      );
    } finally {
      setResending(false);
    }
  }

  if (awaitingConfirmation) {
    return (
      <div className="mt-6 space-y-4">
        <div className="rounded-xl border border-primary/30 bg-primary-light p-5">
          <h2 className="text-base font-semibold text-primary-text">
            Check your inbox
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-foreground">
            {accountMayExist ? (
              <>
                If this email is new, a confirmation link is on its way to{" "}
                <span className="font-semibold">{submittedEmail}</span>. If you
                already have an account, sign in instead or resend the
                confirmation email below.
              </>
            ) : (
              <>
                We sent a confirmation link to{" "}
                <span className="font-semibold">{submittedEmail}</span>. Open
                the link to confirm your email, then sign in to finish setting
                up your account.
              </>
            )}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-foreground">
            The link may take a minute to arrive. Check your spam folder if you
            do not see it.
          </p>
          {isProductReturnPath(nextPath) ? (
            <p className="mt-2 text-xs leading-relaxed text-foreground">
              After you confirm your email, you will return to the product you
              were viewing to continue.
            </p>
          ) : null}
        </div>

        <Link
          href={`/login?next=${encodeURIComponent(nextPath)}`}
          className="flex w-full items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Go to sign in
        </Link>

        <div className="text-center">
          <button
            type="button"
            onClick={handleResend}
            disabled={resending}
            className="text-sm font-semibold text-primary-text hover:text-primary-text-hover disabled:opacity-60"
          >
            {resending ? "Sending…" : "Resend confirmation email"}
          </button>
          {resendMessage ? (
            <p className="mt-2 text-xs text-muted">{resendMessage}</p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}

      {sellerMode ? (
        <div className="rounded-xl border border-primary/20 bg-primary-light/50 px-4 py-3">
          <p className="text-sm font-semibold text-primary-text">Create your seller account</p>
          <p className="mt-1 text-xs leading-relaxed text-foreground">Register with these details and go straight to posting your first item.</p>
        </div>
      ) : null}

      <FormField
        label="Full name"
        name="fullName"
        autoComplete="name"
        required
        error={fieldErrors.fullName}
      />
      <FormField
        label="Email address"
        name="email"
        type="email"
        autoComplete="email"
        required
        error={fieldErrors.email}
      />
      <FormField
        label={sellerMode ? "WhatsApp phone number" : "Phone number"}
        name="phone"
        type="tel"
        autoComplete="tel"
        required={sellerMode}
        hint={sellerMode ? "Use the number buyers can contact on WhatsApp." : "Used for seller contact. You can add this later."}
        error={fieldErrors.phone}
      />
      {sellerMode ? (
        <>
          <label className="block">
            <span className="text-sm font-medium text-foreground">District</span>
            <select
              name="district"
              required
              defaultValue=""
              aria-invalid={fieldErrors.district ? true : undefined}
              className="mt-1.5 w-full rounded-xl border border-border bg-white px-4 py-3 text-base outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
            >
              <option value="" disabled>Select your district</option>
              {districts.map((district) => (
                <option key={district.slug} value={district.slug}>{district.name}</option>
              ))}
            </select>
            {fieldErrors.district ? <span className="mt-1 block text-xs text-red-600">{fieldErrors.district}</span> : null}
          </label>
          <FormField
            label="Area or community"
            name="area"
            required
            autoComplete="address-level3"
            placeholder="Enter your area or community"
            error={fieldErrors.area}
          />
        </>
      ) : null}
      <PasswordField
        label="Password"
        name="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="At least 8 characters."
        error={fieldErrors.password}
      />
      <PasswordField
        label="Confirm password"
        name="confirmPassword"
        autoComplete="new-password"
        required
        error={fieldErrors.confirmPassword}
      />

      <button
        type="submit"
        disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Creating account…
          </>
        ) : (
          "Create account"
        )}
      </button>

      <p className="text-center text-xs leading-relaxed text-muted">
        We will email you a confirmation link. Your account is only active after
        your email is confirmed.
      </p>

      <p className="text-center text-xs leading-relaxed text-muted">
        By creating an account, you agree to CITYMarket&apos;s{" "}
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
        . You will review and accept them before using the marketplace.
      </p>

      <p className="text-center text-sm text-muted">
        Already have an account?{" "}
        <Link
          href={`/login?next=${encodeURIComponent(nextPath)}`}
          className="font-semibold text-primary-text hover:text-primary-text-hover"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
