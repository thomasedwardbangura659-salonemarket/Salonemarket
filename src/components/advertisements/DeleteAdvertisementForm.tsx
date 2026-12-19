"use client";

import { deleteAdvertisementAction } from "@/app/advertisements/actions";

export default function DeleteAdvertisementForm({ adId }: { adId: string }) {
  return (
    <form
      action={deleteAdvertisementAction}
      onSubmit={(event) => {
        const ok = window.confirm(
          "Delete this advertisement? This cannot be undone. Its picture will also be removed."
        );
        if (!ok) event.preventDefault();
      }}
    >
      <input type="hidden" name="adId" value={adId} />
      <button
        type="submit"
        className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100"
      >
        🗑 Delete
      </button>
    </form>
  );
}
