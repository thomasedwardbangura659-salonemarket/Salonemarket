"use client";

import { useEffect, useRef } from "react";
import { useTransportMap } from "./map-context";

export default function VehicleMarker({
  id = "vehicle",
  latitude,
  longitude,
  registrationNumber,
  colour,
  icon,
  selected = false,
  stale = false,
  onClick,
}: {
  id?: string;
  latitude: number;
  longitude: number;
  registrationNumber: string;
  colour?: string;
  icon?: string;
  selected?: boolean;
  stale?: boolean;
  onClick?: () => void;
}) {
  const api = useTransportMap();
  const markerId = `vehicle:${id}`;
  const onClickRef = useRef(onClick);
  useEffect(() => {
    onClickRef.current = onClick;
  });
  const hasClick = Boolean(onClick);

  useEffect(() => {
    api.setMarker({
      id: markerId,
      kind: "vehicle",
      latitude,
      longitude,
      label: registrationNumber,
      colour,
      icon,
      title: `Vehicle ${registrationNumber}`,
      selected,
      stale,
      onClick: hasClick ? () => onClickRef.current?.() : undefined,
    });
  }, [api, markerId, latitude, longitude, registrationNumber, colour, icon, selected, stale, hasClick]);

  useEffect(() => {
    return () => api.removeMarker(markerId);
  }, [api, markerId]);

  return null;
}
