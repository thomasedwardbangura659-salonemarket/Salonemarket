"use client";

import { useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { FormAlert } from "./FormAlert";

export default function AccountClosureRequestForm({
  hasPendingRequest,
}: {
  hasPendingRequest: boolean;
}) {
  const [pendingRequest, setPendingRequest] = useState(hasPendingRequest);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || pendingRequest) return;
    setError(null);
    setMessage(null);

    const cleanReason = reason.trim();
    if (cleanReason.length > 1000) {
      setError("Keep your explanation under 1,000 characters.");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Account requests are not available right now. Please try again later.");
      return;
    }

    setPending(true);
    try {
      const { data: userResult, error: userError } = await supabase.auth.getUser();
      const user = userResult.user;
      if (userError || !user) {
        setError("Your session has expired. Sign in again before submitting this request.");
        return;
      }

      const { error: insertError } = await supabase
        .from("account_closure_requests")
        .insert({
          user_id: user.id,
          reason: cleanReason || null,
          status: "pending",
        });

      if (insertError) {
        if (insertError.code === "23505") {
          setPendingRequest(true);
          setError("You already have an account-closure request awaiting review.");
        } else {
          setError("We could not submit your request. Please try again later.");
        }
        return;
      }

      setPendingRequest(true);
      setReason("");
      setMessage("Your request has been submitted for CITYMarket founder review. Your account remains active until a decision is made.");
    } catch {
      setError("We could not reach the account service. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
      <h2 className="text-base font-semibold">Request account closure</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        You can ask CITYMarket to review closing your account. This is a request only: it does not immediately deactivate or delete your account.
        Any approved closure must be reviewed carefully so existing orders, disputes, payment records and financial audit history are preserved.
      </p>
      {pendingRequest ? (
        <FormAlert tone="warning">
          You already have a closure request awaiting founder review. Your account remains active while it is reviewed.
        </FormAlert>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {error ? <FormAlert tone="error">{error}</FormAlert> : null}
          {message ? <FormAlert tone="success">{message}</FormAlert> : null}
          <label className="block">
            <span className="text-sm font-medium text-foreground">Reason (optional)</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={1000}
              rows={3}
              className="mt-1.5 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
              placeholder="Tell us why you would like to close your account."
            />
          </label>
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? "Submitting…" : "Submit closure request"}
          </button>
        </form>
      )}
    </section>
  );
}
