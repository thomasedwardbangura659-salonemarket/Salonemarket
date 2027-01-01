"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Position = { left: number; top: number };

export default function BackButton() {
  const router = useRouter();
  const [position, setPosition] = useState<Position | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("citymarket-back-button-position");
      if (saved) {
        const value = JSON.parse(saved) as Position;
        if (Number.isFinite(value.left) && Number.isFinite(value.top)) {
          // Restore the saved browser-only position after hydration.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setPosition(value);
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!position) return;
    try { localStorage.setItem("citymarket-back-button-position", JSON.stringify(position)); } catch {}
  }, [position]);

  function goBack() {
    const sameSite = window.history.length > 1 && document.referrer.startsWith(window.location.origin);
    if (sameSite) router.back();
    else router.push("/");
  }

  function onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    if (!drag.current || drag.current.id !== event.pointerId) return;
    if (Math.abs(event.movementX) + Math.abs(event.movementY) > 2) drag.current.moved = true;
    if (!drag.current.moved) return;
    const left = Math.max(8, Math.min(window.innerWidth - 120, event.clientX - drag.current.x));
    const top = Math.max(8, Math.min(window.innerHeight - 56, event.clientY - drag.current.y));
    setPosition({ left, top });
  }
  function onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    const moved = drag.current.moved;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!moved) goBack();
  }

  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { drag.current = null; }}
      aria-label="Go back to the previous page. Drag to move this button."
      title="Drag to move"
      style={position ? { left: position.left, top: position.top, touchAction: "none" } : { touchAction: "none" }}
      className={`no-print fixed z-[59] ${position ? "" : "bottom-24 left-3 sm:bottom-6 sm:left-6"} inline-flex min-h-11 items-center gap-2 rounded-full border border-orange-200 bg-white px-4 text-sm font-semibold text-gray-900 shadow-lg hover:bg-orange-50`}
    >
      <span aria-hidden="true" className="text-lg leading-none">←</span>
      Back
    </button>
  );
}
