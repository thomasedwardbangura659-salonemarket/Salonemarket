"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function AccessibilitySettingsPage() {
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  useEffect(() => {
    setSpeakerEnabled(localStorage.getItem("citymarket-read-aloud-enabled") !== "false");
  }, []);
  function updateSpeaker(enabled: boolean) {
    setSpeakerEnabled(enabled);
    localStorage.setItem("citymarket-read-aloud-enabled", String(enabled));
    window.dispatchEvent(new Event("citymarket-accessibility-settings"));
  }
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Link href="/" className="text-sm font-semibold text-orange-700 hover:underline">← Back to CITYMarket</Link>
      <h1 className="mt-5 text-2xl font-bold text-gray-900">Accessibility settings</h1>
      <p className="mt-2 text-sm text-gray-600">Choose whether the floating read-aloud speaker appears while you use CITYMarket.</p>
      <section className="mt-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" checked={speakerEnabled} onChange={(event) => updateSpeaker(event.target.checked)} className="mt-1 h-5 w-5 accent-orange-600" />
          <span>
            <span className="block font-semibold text-gray-900">Show speaker button</span>
            <span className="mt-1 block text-sm text-gray-600">Turn this off to completely hide the floating speaker. You can return here any time to show it again.</span>
          </span>
        </label>
      </section>
    </main>
  );
}
