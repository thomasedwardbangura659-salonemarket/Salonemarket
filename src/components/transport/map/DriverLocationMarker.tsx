"use client";

import { useEffect, useRef } from "react";
import type { NearbyDriver } from "@/lib/transport/types";
import { useTransportMap } from "./map-context";

export default function DriverLocationMarker({
  driver,
  selected = false,
  stale,
  onClick,
}: {
  driver: NearbyDriver;
  selected?: boolean;
  stale?: boolean;
  onClick?: () => void;
}) {
  const api = useTransportMap();
  const id = `driver:${driver.driver_id}`;
  const onClickRef = useRef(onClick);
  useEffect(() => {
    onClickRef.current = onClick;
  });
  const hasClick = Boolean(onClick);

  useEffect(() => {
    api.setMarker({
      id,
      kind: "driver",
      latitude: driver.latitude,
      longitude: driver.longitude,
      colour: driver.category_colour,
      icon: driver.category_icon,
      title: `${driver.display_name} · ${driver.category_name} · ${driver.registration_number}`,
      stale: stale ?? !driver.is_live,
      selected,
      onClick: hasClick ? () => onClickRef.current?.() : undefined,
    });
  }, [
    api,
    id,
    driver.latitude,
    driver.longitude,
    driver.category_colour,
    driver.category_icon,
    driver.display_name,
    driver.category_name,
    driver.registration_number,
    driver.is_live,
    selected,
    stale,
    hasClick,
  ]);

  useEffect(() => {
    return () => api.removeMarker(id);
  }, [api, id]);

  return null;
}
