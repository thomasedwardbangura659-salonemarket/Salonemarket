"use client";

import { useEffect, useRef } from "react";
import { useTransportMap } from "./map-context";

export default function DestinationMarker({
  id = "destination",
  latitude,
  longitude,
  label = "B",
  title = "Destination",
  selected = false,
  onClick,
}: {
  id?: string;
  latitude: number;
  longitude: number;
  label?: string;
  title?: string;
  selected?: boolean;
  onClick?: () => void;
}) {
  const api = useTransportMap();
  const markerId = `stop:destination:${id}`;
  const onClickRef = useRef(onClick);
  useEffect(() => {
    onClickRef.current = onClick;
  });
  const hasClick = Boolean(onClick);

  useEffect(() => {
    api.setMarker({
      id: markerId,
      kind: "destination",
      latitude,
      longitude,
      label,
      title,
      selected,
      onClick: hasClick ? () => onClickRef.current?.() : undefined,
    });
  }, [api, markerId, latitude, longitude, label, title, selected, hasClick]);

  useEffect(() => {
    return () => api.removeMarker(markerId);
  }, [api, markerId]);

  return null;
}
