"use client";

import { useEffect, useRef } from "react";
import { useTransportMap, type MapMarkerKind } from "./map-context";

function StopMarker({
  kind,
  id,
  latitude,
  longitude,
  label,
  title,
  selected = false,
  onClick,
}: {
  kind: MapMarkerKind;
  id: string;
  latitude: number;
  longitude: number;
  label?: string;
  title?: string;
  selected?: boolean;
  onClick?: () => void;
}) {
  const api = useTransportMap();
  const markerId = `stop:${kind}:${id}`;
  const onClickRef = useRef(onClick);
  useEffect(() => {
    onClickRef.current = onClick;
  });
  const hasClick = Boolean(onClick);

  useEffect(() => {
    api.setMarker({
      id: markerId,
      kind,
      latitude,
      longitude,
      label,
      title,
      selected,
      onClick: hasClick ? () => onClickRef.current?.() : undefined,
    });
  }, [api, markerId, kind, latitude, longitude, label, title, selected, hasClick]);

  useEffect(() => {
    return () => api.removeMarker(markerId);
  }, [api, markerId]);

  return null;
}

export default function PickupMarker({
  id = "pickup",
  latitude,
  longitude,
  label = "A",
  title = "Pickup point",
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
  return (
    <StopMarker
      kind="pickup"
      id={id}
      latitude={latitude}
      longitude={longitude}
      label={label}
      title={title}
      selected={selected}
      onClick={onClick}
    />
  );
}
