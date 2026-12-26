"use client";

import { useEffect, useState } from "react";

type ReadingLanguage = "en" | "kri";

export default function ReadAloud() {
  const [supported, setSupported] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [language, setLanguage] = useState<ReadingLanguage>("en");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    return () => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  function play() {
    if (!supported) return;
    const main = document.querySelector("main");
    const text = (main?.textContent ?? document.body.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 12000);
    if (!text) return;

    window.speechSynthesis.cancel();
    const voices = window.speechSynthesis.getVoices();
    const krioVoice = voices.find((voice) =>
      /(^|[-_])(kri|krio)([-_]|$)/i.test(voice.lang) ||
      /krio/i.test(voice.name)
    );
    const utterance = new SpeechSynthesisUtterance(text);
    if (language === "kri" && krioVoice) {
      utterance.voice = krioVoice;
      utterance.lang = krioVoice.lang;
      setNotice("Using the Krio voice available on this device.");
    } else {
      utterance.lang = "en-GB";
      const englishVoice = voices.find((voice) => /^en(-|_)/i.test(voice.lang));
      if (englishVoice) utterance.voice = englishVoice;
      setNotice(language === "kri"
        ? "No Krio voice is installed on this device. Reading in English instead."
        : "Reading in English.");
    }
    utterance.rate = 0.88;
    utterance.onstart = () => {
      setPlaying(true);
      setPaused(false);
    };
    utterance.onend = () => {
      setPlaying(false);
      setPaused(false);
    };
    utterance.onerror = () => {
      setPlaying(false);
      setPaused(false);
    };
    window.speechSynthesis.speak(utterance);
  }

  function pauseOrResume() {
    if (!supported) return;
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setPaused(false);
    } else if (window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      setPaused(true);
    }
  }

  function stop() {
    if (supported) window.speechSynthesis.cancel();
    setPlaying(false);
    setPaused(false);
  }

  if (!supported) return null;

  return (
    <section
      aria-label="Read this page aloud"
      className="fixed bottom-4 right-3 z-[60] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-orange-200 bg-white p-2 shadow-xl sm:bottom-6 sm:right-6"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="pl-2 text-xs font-semibold text-gray-800 sm:text-sm">
          Listen to this page
        </span>
        <label className="sr-only" htmlFor="read-aloud-language">Reading language</label>
        <select
          id="read-aloud-language"
          value={language}
          onChange={(event) => {
            stop();
            setLanguage(event.target.value as ReadingLanguage);
            setNotice("");
          }}
          className="min-h-10 rounded-xl border border-gray-300 bg-white px-2 text-xs text-gray-800"
          aria-label="Reading language"
        >
          <option value="en">English</option>
          <option value="kri">Krio (if available)</option>
        </select>
        {!playing ? (
          <button
            type="button"
            onClick={play}
            className="min-h-10 rounded-xl bg-orange-500 px-3 text-sm font-bold text-white hover:bg-orange-600"
            aria-label="Read page aloud"
          >
            ▶ Play
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={pauseOrResume}
              className="min-h-10 rounded-xl bg-orange-100 px-3 text-sm font-semibold text-orange-900"
            >
              {paused ? "▶ Resume" : "Ⅱ Pause"}
            </button>
            <button
              type="button"
              onClick={stop}
              className="min-h-10 rounded-xl border border-gray-300 px-3 text-sm font-semibold text-gray-800"
            >
              ■ Stop
            </button>
          </>
        )}
      </div>
      <p className="px-2 pt-1 text-[11px] text-gray-500" aria-live="polite">
        {notice || "Choose a language, then press Play."}
      </p>
    </section>
  );
}
