"use client";

import { useEffect, useRef } from "react";
import { useTransportMap } from "./map-context";

export default function IntermediateStopMarker({
  id,
  latitude,
  longitude,
  label,
  title = "Intermediate stop",
  colour,
  selected = false,
  onClick,
}: {
  id: string;
  latitude: number;
  longitude: number;
  label: string;
  title?: string;
  colour?: string;
  selected?: boolean;
  onClick?: () => void;
}) {
  const api = useTransportMap();
  const markerId = `stop:intermediate:${id}`;
  const onClickRef = useRef(onClick);
  useEffect(() => {
    onClickRef.current = onClick;
  });
  const hasClick = Boolean(onClick);

  useEffect(() => {
    api.setMarker({
      id: markerId,
      kind: "intermediate",
      latitude,
      longitude,
      label,
      title,
      colour,
      selected,
      onClick: hasClick ? () => onClickRef.current?.() : undefined,
    });
  }, [api, markerId, latitude, longitude, label, title, colour, selected, hasClick]);

  useEffect(() => {
    return () => api.removeMarker(markerId);
  }, [api, markerId]);

  return null;
}
