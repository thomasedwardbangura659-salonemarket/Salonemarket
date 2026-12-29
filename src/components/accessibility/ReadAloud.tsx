"use client";

import { useEffect, useRef, useState } from "react";

type ReadingLanguage = "en" | "kri";
type PlayerPosition = { left: number; top: number };

export default function ReadAloud() {
  const [supported, setSupported] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [language, setLanguage] = useState<ReadingLanguage>("en");
  const [notice, setNotice] = useState("");
  const [minimized, setMinimized] = useState(false);
  const [position, setPosition] = useState<PlayerPosition | null>(null);
  const [enabled, setEnabled] = useState(true);
  const dragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // These values are restored from browser-only storage after hydration.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    try {
      const savedPosition = window.localStorage.getItem("citymarket-read-aloud-position");
      const savedMinimized = window.localStorage.getItem("citymarket-read-aloud-minimized");
      if (savedPosition) {
        const parsed = JSON.parse(savedPosition) as PlayerPosition;
        if (Number.isFinite(parsed.left) && Number.isFinite(parsed.top)) {
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setPosition(parsed);
        }
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMinimized(savedMinimized === "true");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEnabled(window.localStorage.getItem("citymarket-read-aloud-enabled") !== "false");
    } catch {
      // The player remains usable when browser storage is unavailable.
    }
    return () => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    function syncEnabled() {
      setEnabled(window.localStorage.getItem("citymarket-read-aloud-enabled") !== "false");
      if (window.localStorage.getItem("citymarket-read-aloud-enabled") === "false") {
        window.speechSynthesis?.cancel();
        setPlaying(false);
        setPaused(false);
      }
    }
    window.addEventListener("citymarket-accessibility-settings", syncEnabled);
    return () => window.removeEventListener("citymarket-accessibility-settings", syncEnabled);
  }, []);

  useEffect(() => {
    if (!position) return;
    try {
      window.localStorage.setItem("citymarket-read-aloud-position", JSON.stringify(position));
    } catch {
      // Ignore storage restrictions.
    }
  }, [position]);

  useEffect(() => {
    try {
      window.localStorage.setItem("citymarket-read-aloud-minimized", String(minimized));
    } catch {
      // Ignore storage restrictions.
    }
  }, [minimized]);

  function play() {
    if (!supported) return;
    const main = document.querySelector("main");
    const text = (main?.textContent ?? document.body.textContent ?? "")
      .replace(/\\s+/g, " ")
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

  function startDragging(event: React.PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    const rect = event.currentTarget.parentElement?.getBoundingClientRect()
      ?? event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function drag(event: React.PointerEvent<HTMLElement>) {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    const width = minimized ? 52 : 360;
    const height = minimized ? 52 : 150;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, event.clientX - dragRef.current.offsetX));
    const top = Math.max(8, Math.min(window.innerHeight - height - 8, event.clientY - dragRef.current.offsetY));
    setPosition({ left, top });
  }

  function stopDragging(event: React.PointerEvent<HTMLElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  if (!supported || !enabled) return null;

  const dragHandleProps = {
    onPointerDown: startDragging,
    onPointerMove: drag,
    onPointerUp: stopDragging,
    onPointerCancel: stopDragging,
    style: { touchAction: "none" as const, cursor: "move" },
  };

  return (
    <section
      aria-label="Read this page aloud"
      style={position ? { left: position.left, top: position.top } : undefined}
      className={`no-print fixed z-[60] ${position ? "" : "bottom-4 right-3 sm:bottom-6 sm:right-6"} max-w-[calc(100vw-1rem)] rounded-2xl border border-orange-200 bg-white p-2 shadow-xl`}
    >
      {minimized ? (
        <button
          type="button"
          {...dragHandleProps}
          onClick={() => setMinimized(false)}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-orange-500 text-xl text-white shadow-lg hover:bg-orange-600"
          aria-label="Show voice player (drag to move)"
          title="Show voice player — drag to move"
        >
          <span aria-hidden="true">🔊</span>
        </button>
      ) : (
        <>
          <div className="mb-1 flex items-center justify-between gap-3 rounded-lg bg-orange-50 px-2 py-1">
            <span
              {...dragHandleProps}
              className="select-none text-xs font-semibold text-gray-700"
              aria-label="Drag to move voice player"
              title="Drag to move"
            >
              ⠿ Move player
            </span>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="rounded-md px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-orange-100"
              aria-label="Hide voice player"
              title="Hide voice player"
            >
              Hide
            </button>
          </div>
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
        </>
      )}
    </section>
  );
}
