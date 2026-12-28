"use client";

import { useEffect } from "react";

export default function PreferenceSync() {
  useEffect(() => {
    try {
      const raw = localStorage.getItem("citymarket-user-preferences");
      if (!raw) return;
      const prefs = JSON.parse(raw);
      const root = document.documentElement;
      root.dataset.citymarketTheme = prefs.theme === "dark" ? "dark" : "light";
      root.dataset.citymarketContrast = String(prefs.contrast === true);
      root.dataset.citymarketTextSize = ["small", "normal", "large", "extra-large"].includes(prefs.textSize) ? prefs.textSize : "normal";
      if (typeof prefs.speaker === "boolean") {
        localStorage.setItem("citymarket-read-aloud-enabled", String(prefs.speaker));
        window.dispatchEvent(new Event("citymarket-accessibility-settings"));
      }
    } catch {
      // Ignore invalid or unavailable local preferences.
    }
  }, []);
  return null;
}
