"use client";

import dynamic from "next/dynamic";
import type { TransportMapProps } from "./TransportMap";

const TransportMapDynamic = dynamic(() => import("./TransportMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[240px] w-full items-center justify-center rounded-2xl border border-border bg-gray-100">
      <div className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-muted shadow-sm">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
        Loading map…
      </div>
    </div>
  ),
});

export default function MapShell(props: TransportMapProps) {
  return <TransportMapDynamic {...props} />;
}
