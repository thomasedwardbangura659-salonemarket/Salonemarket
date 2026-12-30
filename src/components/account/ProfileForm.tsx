"use client";

import { useActionState, useState, type FormEvent } from "react";
import { updateProfileAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";
import type { MarketplaceDistrict } from "@/lib/marketplace";
import { isValidEmail } from "@/lib/validation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";

const selectClass =
  "mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted";

export default function ProfileForm({
  email,
  defaultName,
  defaultPhone,
  locations,
  defaultDistrict = "",
  defaultLocality = "",
}: {
  email: string;
  defaultName: string;
  defaultPhone: string;
  locations: MarketplaceDistrict[];
  defaultDistrict?: string;
  defaultLocality?: string;
}) {
  const [state, formAction, pending] = useActionState(
    updateProfileAction,
    initialFormState
  );
  const [district, setDistrict] = useState(defaultDistrict);
  const [locality, setLocality] = useState(defaultLocality);
  const [newEmail, setNewEmail] = useState("");
  const [nonce, setNonce] = useState("");
  const [emailStep, setEmailStep] = useState<"idle" | "code-sent" | "submitted">("idle");
  const [emailPending, setEmailPending] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const selectedDistrict = locations.find((item) => item.slug === district);
  const fieldErrors = state.fieldErrors ?? {};

  async function sendReauthenticationCode() {
    setEmailError(null);
    setEmailMessage(null);
    if (!isValidEmail(newEmail)) {
      setEmailError("Enter a valid new email address.");
      return;
    }
    if (newEmail.trim().toLowerCase() === email.trim().toLowerCase()) {
      setEmailError("Enter an email address different from your current one.");
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setEmailError("Email changes are not available right now. Please try again later.");
      return;
    }

    setEmailPending(true);
    try {
      const { error } = await supabase.auth.reauthenticate();
      if (error) {
        setEmailError("We could not send the identity-verification code. Please try again later.");
        return;
      }
      setEmailStep("code-sent");
      setEmailMessage(`A verification code was sent to your current email address (${email}). Enter that code to authorise the change.`);
    } catch {
      setEmailError("We could not reach the authentication service. Check your connection and try again.");
    } finally {
      setEmailPending(false);
    }
  }

  async function submitEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailError(null);
    setEmailMessage(null);
    const cleanEmail = newEmail.trim();
    const cleanNonce = nonce.trim();
    if (!isValidEmail(cleanEmail)) {
      setEmailError("Enter a valid new email address.");
      return;
    }
    if (!/^\\d{6}$/.test(cleanNonce)) {
      setEmailError("Enter the six-digit verification code sent to your current email.");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setEmailError("Email changes are not available right now. Please try again later.");
      return;
    }

    setEmailPending(true);
    try {
      const { error } = await supabase.auth.updateUser(
        { email: cleanEmail, nonce: cleanNonce },
        { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/account/profile")}` }
      );
      if (error) {
        const lower = error.message.toLowerCase();
        setEmailError(
          lower.includes("nonce") || lower.includes("otp") || lower.includes("token")
            ? "That verification code is invalid or expired. Request a new code and try again."
            : lower.includes("already") || lower.includes("exists")
              ? "That email address cannot be used. Try another email address."
              : "We could not request the email change. Check the details and try again."
        );
        return;
      }
      setEmailStep("submitted");
      setNonce("");
      setEmailMessage("Your email-change request was accepted. Follow the confirmation instructions sent by Supabase before the new email becomes active. Your current email remains in use until confirmation is complete.");
    } catch {
      setEmailError("We could not reach the authentication service. Check your connection and try again.");
    } finally {
      setEmailPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <form action={formAction} className="space-y-4" noValidate>
        {state.status === "error" ? (
          <FormAlert tone="error">{state.message}</FormAlert>
        ) : null}
        {state.status === "success" ? (
          <FormAlert tone="success">{state.message}</FormAlert>
        ) : null}

        <div>
          <span className="text-sm font-medium text-foreground">Account email</span>
          <p className="mt-1.5 rounded-lg border border-border bg-gray-100 px-3 py-2.5 text-sm text-muted">
            {email}
          </p>
          <p className="mt-1 text-xs text-muted">
            Your current email remains active until a requested change is confirmed.
          </p>
        </div>

        <FormField
          label="Full name"
          name="fullName"
          autoComplete="name"
          required
          defaultValue={defaultName}
          error={state.fieldErrors?.fullName}
        />
        <FormField
          label="Phone number"
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={defaultPhone}
          hint="Used for account contact and seller enquiries. This number is not phone-verified."
          error={state.fieldErrors?.phone}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block" htmlFor="district">
            <span className="text-sm font-medium text-foreground">
              District
              <span className="ml-1 text-xs font-normal text-muted">(optional)</span>
            </span>
            <select
              id="district"
              name="district"
              value={district}
              onChange={(event) => {
                setDistrict(event.target.value);
                setLocality("");
              }}
              aria-invalid={fieldErrors.district ? true : undefined}
              aria-describedby={fieldErrors.district ? "district-error" : undefined}
              className={`${selectClass} ${fieldErrors.district ? "border-red-300 focus:border-red-400 focus:ring-red-200" : ""}`}
            >
              <option value="">Select district</option>
              {locations.map((item) => (
                <option key={item.slug} value={item.slug}>{item.name} District</option>
              ))}
            </select>
            {fieldErrors.district ? (
              <span id="district-error" className="mt-1 block text-xs text-red-600">{fieldErrors.district}</span>
            ) : null}
          </label>

          <label className="block" htmlFor="locality">
            <span className="text-sm font-medium text-foreground">
              Town, city or community
              <span className="ml-1 text-xs font-normal text-muted">(optional)</span>
            </span>
            <select
              id="locality"
              name="locality"
              value={selectedDistrict ? locality : ""}
              disabled={!selectedDistrict}
              onChange={(event) => setLocality(event.target.value)}
              aria-invalid={fieldErrors.locality ? true : undefined}
              aria-describedby={fieldErrors.locality ? "locality-error" : undefined}
              className={`${selectClass} ${fieldErrors.locality ? "border-red-300 focus:border-red-400 focus:ring-red-200" : ""}`}
            >
              <option value="">
                {selectedDistrict ? `Select a town or community in ${selectedDistrict.name}` : "Select a district first"}
              </option>
              {selectedDistrict?.localities.map((item) => (
                <option key={item.slug} value={item.slug}>{item.name}</option>
              ))}
            </select>
            {fieldErrors.locality ? (
              <span id="locality-error" className="mt-1 block text-xs text-red-600">{fieldErrors.locality}</span>
            ) : (
              <span className="mt-1 block text-xs text-muted">Used to show relevant listings near you.</span>
            )}
          </label>
        </div>

        <button
          type="submit"
          disabled={pending}
          className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
        >
          {pending ? "Saving…" : "Save changes"}
        </button>
      </form>

      <section className="border-t border-border pt-5">
        <h3 className="text-sm font-semibold text-foreground">Change email address</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          We first verify your identity using a one-time code sent to your current email. Supabase may also require confirmation of the new address.
        </p>
        {emailError ? <div className="mt-3"><FormAlert tone="error">{emailError}</FormAlert></div> : null}
        {emailMessage ? <div className="mt-3"><FormAlert tone={emailStep === "submitted" ? "success" : "warning"}>{emailMessage}</FormAlert></div> : null}
        {emailStep !== "submitted" ? (
          <form onSubmit={submitEmailChange} className="mt-3 space-y-3">
            <label className="block">
              <span className="text-sm font-medium text-foreground">New email address</span>
              <input
                type="email"
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                autoComplete="email"
                required
                className="mt-1.5 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
                placeholder="name@example.com"
              />
            </label>
            {emailStep === "code-sent" ? (
              <label className="block">
                <span className="text-sm font-medium text-foreground">Six-digit code from your current email</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={nonce}
                  onChange={(event) => setNonce(event.target.value.replace(/\\D/g, "").slice(0, 6))}
                  maxLength={6}
                  required
                  className="mt-1.5 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm tracking-widest outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
                  placeholder="000000"
                />
                <button type="button" onClick={sendReauthenticationCode} disabled={emailPending} className="mt-2 text-xs font-semibold text-primary-text underline disabled:opacity-60">
                  Resend identity-verification code
                </button>
              </label>
            ) : null}
            <button
              type={emailStep === "code-sent" ? "submit" : "button"}
              onClick={emailStep === "idle" ? sendReauthenticationCode : undefined}
              disabled={emailPending}
              className="rounded-lg border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {emailPending ? "Please wait…" : emailStep === "code-sent" ? "Request email change" : "Send verification code"}
            </button>
          </form>
        ) : null}
      </section>
    </div>
  );
}
