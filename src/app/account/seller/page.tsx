import type { Metadata } from "next";
import { FormAlert } from "@/components/account/FormAlert";
import SellerProfileForm from "@/components/account/SellerProfileForm";
import {
  formatAccountDate,
  sellerTypeLabel,
  verificationMeta,
  type SellerProfile,
} from "@/lib/account-types";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Seller Dashboard — Salone Market",
  description: "Set up and manage your Salone Market seller profile.",
};

function statusMessage(status: SellerProfile["verification_status"]): string {
  switch (status) {
    case "verified":
      return "Your seller profile is verified. Buyers can see that your account has been reviewed.";
    case "rejected":
      return "Your seller profile needs attention. Review your details, then save to put it back into the review queue.";
    case "suspended":
      return "Your seller profile is suspended. Please contact Salone Market support for help.";
    default:
      return "Your seller profile is awaiting review. Verification is never granted automatically.";
  }
}

export default async function SellerAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase, user } = await requireUser();

  const { data: sellerData, error } = await supabase
    .from("seller_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  const seller = (sellerData ?? null) as SellerProfile | null;
  const submitted = params.submitted === "1";
  const updated = params.updated === "1";
  const onboarding = params.onboarding === "1";
  const badge = seller ? verificationMeta(seller.verification_status) : null;

  return (
    <div className="space-y-4">
      {submitted ? (
        <FormAlert tone="success">
          Your seller profile was submitted. It is now pending review — we will
          never verify a seller automatically.
        </FormAlert>
      ) : null}
      {updated ? (
        <FormAlert tone="success">
          Your seller details were saved.
        </FormAlert>
      ) : null}
      {onboarding ? (
        <FormAlert tone="info">
          Your seller account is ready. Complete the profile below and submit it
          for verification.
        </FormAlert>
      ) : null}
      {error?.code === "42P01" ? (
        <FormAlert tone="warning">
          The seller profile tables are not set up yet. Apply the SQL migrations
          in <code className="font-mono text-xs">supabase/migrations</code>{" "}
          before submitting.
        </FormAlert>
      ) : null}

      {seller ? (
        <>
          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  {seller.store_name}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {sellerTypeLabel(seller.seller_type)} · {seller.city}
                </p>
              </div>
              {badge ? (
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
                >
                  {badge.label}
                </span>
              ) : null}
            </div>

            <p className="mt-4 rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm leading-relaxed text-foreground">
              {statusMessage(seller.verification_status)}
            </p>

            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted">Contact phone</dt>
                <dd className="mt-0.5 font-medium">{seller.contact_phone}</dd>
              </div>
              <div>
                <dt className="text-muted">Area</dt>
                <dd className="mt-0.5 font-medium">
                  {seller.area || "Not specified"}
                </dd>
              </div>
              {seller.seller_type === "business" ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted">Business address</dt>
                  <dd className="mt-0.5 font-medium">
                    {seller.business_address || "Not specified"}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-muted">Submitted</dt>
                <dd className="mt-0.5 font-medium">
                  {formatAccountDate(seller.created_at)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Verified</dt>
                <dd className="mt-0.5 font-medium">
                  {formatAccountDate(seller.verified_at)}
                </dd>
              </div>
            </dl>

            <div className="mt-4">
              <p className="text-sm text-muted">About the store</p>
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">
                {seller.description}
              </p>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold">Edit seller details</h2>
            <p className="mt-1 text-sm text-muted">
              You can update your details at any time. Verification status is
              controlled by Salone Market, not by this form.
            </p>
            <div className="mt-5">
              <SellerProfileForm
                mode="edit"
                defaults={{
                  sellerType: seller.seller_type,
                  storeName: seller.store_name,
                  contactPhone: seller.contact_phone,
                  city: seller.city,
                  area: seller.area ?? "",
                  description: seller.description,
                  businessAddress: seller.business_address ?? "",
                }}
              />
            </div>
          </section>
        </>
      ) : (
        <>
          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold">Become a seller</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Add a seller profile to tell buyers who you are and where you
              operate. Individual sellers and registered businesses are both
              welcome.
            </p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              <li className="flex gap-2">
                <span className="text-primary">✓</span>
                Choose individual or business selling.
              </li>
              <li className="flex gap-2">
                <span className="text-primary">✓</span>
                Submit details for verification — no automatic approval.
              </li>
              <li className="flex gap-2">
                <span className="text-primary">✓</span>
                Update your details whenever your business changes.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold">Seller profile</h2>
            <p className="mt-1 text-sm text-muted">
              All fields marked required are needed for review.
            </p>
            <div className="mt-5">
              <SellerProfileForm mode="create" />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
