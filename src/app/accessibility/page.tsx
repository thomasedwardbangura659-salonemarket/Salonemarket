"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Preferences = {
  speaker: boolean;
  theme: "light" | "dark";
  textSize: "small" | "normal" | "large" | "extra-large";
  contrast: boolean;
  language: "en" | "fr" | "kri";
  notifications: { orders: boolean; messages: boolean; marketplace: boolean };
};

const defaults: Preferences = {
  speaker: true, theme: "light", textSize: "normal", contrast: false,
  language: "en",
  notifications: { orders: true, messages: true, marketplace: false },
};
const STORAGE_KEY = "citymarket-user-preferences";

function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object") return defaults;
    return {
      ...defaults, ...saved,
      notifications: { ...defaults.notifications, ...(saved.notifications || {}) },
    };
  } catch { return defaults; }
}

export default function AccessibilitySettingsPage() {
  const [prefs, setPrefs] = useState<Preferences>(defaults);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Browser-only preferences are loaded after hydration to avoid SSR markup mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(readPreferences());
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
      localStorage.setItem("citymarket-read-aloud-enabled", String(prefs.speaker));
      document.documentElement.dataset.citymarketTheme = prefs.theme;
      document.documentElement.dataset.citymarketContrast = String(prefs.contrast);
      document.documentElement.dataset.citymarketTextSize = prefs.textSize;
      window.dispatchEvent(new Event("citymarket-accessibility-settings"));
    } catch { /* Preferences remain active for this page if storage is unavailable. */ }
  }, [prefs, ready]);

  function update<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    setPrefs(current => ({ ...current, [key]: value }));
  }
  function toggleNotification(key: keyof Preferences["notifications"], value: boolean) {
    setPrefs(current => ({ ...current, notifications: { ...current.notifications, [key]: value } }));
  }

  const section = "rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6";
  const heading = "text-lg font-bold text-gray-900";
  const label = "block text-sm font-semibold text-gray-800";
  const select = "mt-2 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900";

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6">
      <Link href="/" className="text-sm font-semibold text-orange-700 hover:underline">← Back to CITYMarket</Link>
      <div>
        <h1 className="mt-3 text-2xl font-bold text-gray-900">Your settings</h1>
        <p className="mt-2 text-sm text-gray-600">Choose how CITYMarket looks and works for you. Your choices are saved on this device and do not change other people&apos;s settings.</p>
      </div>

      <section className={section}>
        <h2 className={heading}>Accessibility</h2>
        <div className="mt-4 divide-y divide-gray-100">
          <label className="flex items-start justify-between gap-4 py-3">
            <span><span className={label}>Show speaker button</span><span className="mt-1 block text-sm text-gray-600">Turn off to hide the floating speaker on every page.</span></span>
            <input aria-label="Show speaker button" type="checkbox" checked={prefs.speaker} onChange={e => update("speaker", e.target.checked)} className="mt-1 h-5 w-5 accent-orange-600" />
          </label>
          <p className="py-3 text-sm text-gray-600">Move the speaker or Back button by dragging it to a new position on the screen. Their positions are saved on this device.</p>
          <label className="block py-3"><span className={label}>Text size</span><select className={select} value={prefs.textSize} onChange={e => update("textSize", e.target.value as Preferences["textSize"])}><option value="small">Small</option><option value="normal">Normal</option><option value="large">Large</option><option value="extra-large">Extra large</option></select></label>
          <label className="flex items-center justify-between gap-4 py-3"><span><span className={label}>High contrast</span><span className="mt-1 block text-sm text-gray-600">Increase contrast for easier reading.</span></span><input type="checkbox" aria-label="High contrast" checked={prefs.contrast} onChange={e => update("contrast", e.target.checked)} className="h-5 w-5 accent-orange-600" /></label>
        </div>
      </section>

      <section className={section}>
        <h2 className={heading}>Appearance</h2>
        <label className="mt-4 block"><span className={label}>Display theme</span><select className={select} value={prefs.theme} onChange={e => update("theme", e.target.value as Preferences["theme"])}><option value="light">Light</option><option value="dark">Dark</option></select></label>
      </section>

      <section className={section}>
        <h2 className={heading}>Language</h2>
        <label className="mt-4 block"><span className={label}>Preferred language</span><select className={select} value={prefs.language} onChange={e => update("language", e.target.value as Preferences["language"])}><option value="en">English</option><option value="fr">French</option><option value="kri">Krio</option></select></label>
        <p className="mt-2 text-xs text-gray-500">This saves your language preference. Full translation is shown as each language becomes available.</p>
      </section>

      <section className={section}>
        <h2 className={heading}>Notifications</h2>
        <p className="mt-1 text-sm text-gray-600">Choose the types of updates you want to receive where supported.</p>
        <div className="mt-3 divide-y divide-gray-100">
          {([["orders","Order updates"],["messages","Messages"],["marketplace","Marketplace news and offers"]] as const).map(([key,title]) => <label key={key} className="flex items-center justify-between gap-4 py-3"><span className={label}>{title}</span><input type="checkbox" checked={prefs.notifications[key]} onChange={e => toggleNotification(key,e.target.checked)} aria-label={title} className="h-5 w-5 accent-orange-600" /></label>)}
        </div>
      </section>

      <section className={section}>
        <h2 className={heading}>Account, privacy and security</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Link className="rounded-xl border border-orange-200 px-4 py-3 text-sm font-semibold text-orange-800 hover:bg-orange-50" href="/account/profile">Edit profile information →</Link>
          <Link className="rounded-xl border border-orange-200 px-4 py-3 text-sm font-semibold text-orange-800 hover:bg-orange-50" href="/forgot-password">Change or reset password →</Link>
          <Link className="rounded-xl border border-orange-200 px-4 py-3 text-sm font-semibold text-orange-800 hover:bg-orange-50" href="/privacy">Privacy policy →</Link>
          <Link className="rounded-xl border border-orange-200 px-4 py-3 text-sm font-semibold text-orange-800 hover:bg-orange-50" href="/terms">Terms and conditions →</Link>
        </div>
        <p className="mt-3 text-xs text-gray-500">Account and password changes are protected by CITYMarket sign-in. Notification preferences are saved here; actual delivery depends on the notification service being enabled.</p>
      </section>
      <p role="status" aria-live="polite" className="text-sm font-medium text-green-700">{ready ? "Your settings are saved automatically on this device." : "Loading your settings…"}</p>
    </main>
  );
}
