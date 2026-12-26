"use client";

import { useRouter } from "next/navigation";

export default function BackButton() {
  const router = useRouter();

  function goBack() {
    const hasSameSiteHistory =
      window.history.length > 1 &&
      document.referrer.startsWith(window.location.origin);

    if (hasSameSiteHistory) {
      router.back();
    } else {
      router.push("/");
    }
  }

  return (
    <button
      type="button"
      onClick={goBack}
      aria-label="Go back to the previous page"
      className="fixed bottom-24 left-3 z-[59] inline-flex min-h-11 items-center gap-2 rounded-full border border-orange-200 bg-white px-4 text-sm font-semibold text-gray-900 shadow-lg hover:bg-orange-50 sm:bottom-6 sm:left-6"
    >
      <span aria-hidden="true" className="text-lg leading-none">←</span>
      Back
    </button>
  );
}
