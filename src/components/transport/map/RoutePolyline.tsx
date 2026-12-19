"use client";

import { useEffect } from "react";
import { useTransportMap } from "./map-context";

export default function RoutePolyline({
  id = "route",
  coordinates,
  colour = "#f97316",
  width = 5,
  dashed = false,
}: {
  id?: string;
  coordinates: [number, number][];
  colour?: string;
  width?: number;
  dashed?: boolean;
}) {
  const api = useTransportMap();
  const polylineId = `polyline:${id}`;
  const valid = Array.isArray(coordinates) && coordinates.length >= 2;

  useEffect(() => {
    if (!valid) {
      api.removePolyline(polylineId);
      return;
    }
    api.setPolyline(polylineId, coordinates, { colour, width, dashed });
  }, [api, polylineId, coordinates, colour, width, dashed, valid]);

  useEffect(() => {
    return () => api.removePolyline(polylineId);
  }, [api, polylineId]);

  return null;
}
