"use client";

import { useEffect, useRef } from "react";
import { useTransportMap, type LatLngPoint } from "./map-context";

export default function MapCamera({
  center = null,
  zoom,
  fitPoints = null,
  fitKey = "",
  padding = 56,
  nonce = 0,
}: {
  center?: LatLngPoint | null;
  zoom?: number;
  fitPoints?: LatLngPoint[] | null;
  fitKey?: string;
  padding?: number;
  nonce?: number;
}) {
  const api = useTransportMap();
  const lastKeyRef = useRef<string>("");

  useEffect(() => {
    if (!api.ready) return;
    const body = fitPoints && fitPoints.length > 0 ? `fit:${fitKey}` : center ? `center:${center.latitude},${center.longitude},${zoom ?? ""}` : "";
    const key = body ? `${body}@${nonce}` : "";
    if (!key || key === lastKeyRef.current) return;
    lastKeyRef.current = key;
    if (fitPoints && fitPoints.length > 0) {
      api.fitBounds(fitPoints, padding);
      return;
    }
    if (center) {
      api.flyTo(center.latitude, center.longitude, zoom);
    }
  }, [api, center, zoom, fitPoints, fitKey, padding, nonce]);

  return null;
}
