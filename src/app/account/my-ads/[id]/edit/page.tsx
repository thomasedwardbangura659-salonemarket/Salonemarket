import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import AdvertisementForm from "@/components/advertisements/AdvertisementForm";
import {
  advertisementImagePublicUrl,
  type AdvertisementRecord,
} from "@/lib/advertisements";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingRelationError,
} from "@/lib/db-errors";
import { isUuid } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Edit Advertisement — CITYMarket",
  description: "Update your flyer or poster advertisement on CITYMarket.",
};

export default async function EditAdvertisementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const { supabase, user } = await requireUser();
  const adResult = await supabase
    .from("advertisements")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  const error = adResult.error;
  if (
    error &&
    (isMissingRelationError(error.code) || isMissingColumnError(error.code))
  ) {
    return (
      <div className="space-y-4">
        <Link
          href="/account/my-ads"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          ← Back to my advertisements
        </Link>
        <FormAlert tone="warning">
          Advertisements are not available right now. Please try again later.
        </FormAlert>
      </div>
    );
  }
  if (error) {
    return (
      <div className="space-y-4">
        <Link
          href="/account/my-ads"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          ← Back to my advertisements
        </Link>
        <FormAlert tone="error">
          We could not load this advertisement right now. Please refresh the
          page or try again shortly.
        </FormAlert>
      </div>
    );
  }

  const ad = adResult.data as AdvertisementRecord | null;
  if (!ad || ad.user_id !== user.id) notFound();

  const existingImageUrl = advertisementImagePublicUrl(ad.image_path);

  return (
    <div className="space-y-4">
      <Link
        href="/account/my-ads"
        className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
      >
        ← Back to my advertisements
      </Link>

      {ad.status === "removed" ? (
        <section className="rounded-xl border border-red-200 bg-red-50 p-5 sm:p-6">
          <h2 className="text-base font-semibold text-red-800">
            This advertisement was removed
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-red-800">
            CITYMarket staff removed this advertisement, so it can no longer be
            edited or published again. Contact CITYMarket support if you believe
            this was a mistake.
          </p>
          {ad.moderation_note ? (
            <p className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm text-red-800">
              Note from CITYMarket: {ad.moderation_note}
            </p>
          ) : null}
        </section>
      ) : (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <h1 className="text-xl font-bold sm:text-2xl">
            Edit your advertisement
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            Change the picture or the words, check the preview, then save.
          </p>
          <div className="mt-5">
            <AdvertisementForm
              userId={user.id}
              mode="edit"
              adId={ad.id}
              imagesEnabled={true}
              defaults={{
                title: ad.title,
                description: ad.description,
                contactPhone: ad.contact_phone,
                existingImagePath: ad.image_path,
                existingImageUrl: existingImageUrl ?? undefined,
              }}
            />
          </div>
        </section>
      )}
    </div>
  );
}
