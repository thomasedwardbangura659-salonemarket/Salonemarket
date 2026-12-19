"use client";

import { useEffect } from "react";
import { useTransportMap } from "./map-context";

export default function PassengerLocationMarker({
  id = "passenger",
  latitude,
  longitude,
  accuracyM,
  title = "Passenger location (shared with consent)",
}: {
  id?: string;
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  title?: string;
}) {
  const api = useTransportMap();
  const markerId = `passenger:${id}`;
  const circleId = `passenger-accuracy:${id}`;

  useEffect(() => {
    api.setMarker({
      id: markerId,
      kind: "passenger",
      latitude,
      longitude,
      title,
    });
    if (accuracyM && accuracyM > 0) {
      api.setCircle(circleId, {
        latitude,
        longitude,
        radius_m: Math.min(accuracyM, 2000),
        colour: "#2563eb",
      });
    } else {
      api.removeCircle(circleId);
    }
  }, [api, markerId, circleId, latitude, longitude, accuracyM, title]);

  useEffect(() => {
    return () => {
      api.removeMarker(markerId);
      api.removeCircle(circleId);
    };
  }, [api, markerId, circleId]);

  return null;
}
