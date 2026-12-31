"use client";

import { useCallback, useEffect, useState } from "react";

type Notice = {
  id: string;
  order_id: string;
  status: string;
  title: string;
  message: string;
  created_at: string;
  read_at: string | null;
};

export default function OrderNotifications() {
  const [items, setItems] = useState<Notice[]>([]);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      if (response.status === 401) return;
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Notifications are unavailable.");
      setItems(Array.isArray(data.notifications) ? data.notifications : []);
      setError("");
    } catch {
      setError("Notifications could not be loaded. Refresh to try again.");
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [refresh]);

  async function markAllRead() {
    const ids = items.filter(item => !item.read_at).map(item => item.id);
    if (!ids.length) return;
    const response = await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    if (!response.ok) {
      setError("Could not mark notifications as read.");
      return;
    }
    const now = new Date().toISOString();
    setItems(current => current.map(item => ids.includes(item.id) ? { ...item, read_at: now } : item));
  }

  const unread = items.filter(item => !item.read_at).length;

  return (
    <section aria-label="Order notifications" className="rounded-xl border border-border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Order notifications</h2>
          <p className="text-xs text-muted">{unread} unread · updates refresh automatically</p>
        </div>
        <button type="button" onClick={markAllRead} disabled={!unread}
          className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-50">
          Mark all read
        </button>
      </div>
      {error ? <p role="status" className="mt-3 text-xs text-red-700">{error}</p> : null}
      {items.length === 0 ? <p className="mt-3 text-sm text-muted">No order notifications yet.</p> : (
        <ul className="mt-3 space-y-2">
          {items.slice(0, 8).map(item => (
            <li key={item.id} className={`rounded-lg border p-3 ${item.read_at ? "border-border" : "border-primary/40 bg-primary/5"}`}>
              <p className="text-sm font-semibold">{item.title}</p>
              <p className="mt-1 text-sm text-muted">{item.message}</p>
              <p className="mt-1 text-xs text-muted">Order {item.order_id.slice(0, 8).toUpperCase()} · {new Date(item.created_at).toLocaleString()}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
