"use client";

import { useEffect, useState } from "react";

export default function ReadAloud() {
  const [supported, setSupported] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);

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
      .replace(/\\s+/g, " ")
      .trim()
      .slice(0, 12000);
    if (!text) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-GB";
    utterance.rate = 0.9;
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
      <div className="flex items-center gap-2">
        <span className="pl-2 text-xs font-semibold text-gray-800 sm:text-sm">
          Listen to this page
        </span>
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
      <p className="px-2 pt-1 text-[11px] text-gray-500">
        Hear the words on this page spoken aloud.
      </p>
    </section>
  );
}
