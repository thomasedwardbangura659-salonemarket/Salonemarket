"use client";

import { createContext, useContext } from "react";

export type MapMarkerKind =
  | "driver"
  | "vehicle"
  | "passenger"
  | "me"
  | "pickup"
  | "intermediate"
  | "destination";

export type MapMarkerSpec = {
  id: string;
  kind: MapMarkerKind;
  latitude: number;
  longitude: number;
  label?: string;
  title?: string;
  colour?: string;
  icon?: string;
  stale?: boolean;
  selected?: boolean;
  onClick?: () => void;
};

export type PolylineStyle = {
  colour: string;
  width?: number;
  dashed?: boolean;
};

export type AccuracyCircleSpec = {
  latitude: number;
  longitude: number;
  radius_m: number;
  colour?: string;
};

export type ClusterPoint = {
  id: string;
  latitude: number;
  longitude: number;
  colour?: string;
  title?: string;
};

export type LatLngPoint = { latitude: number; longitude: number };

export type TransportMapApi = {
  ready: boolean;
  setMarker: (spec: MapMarkerSpec) => void;
  removeMarker: (id: string) => void;
  setPolyline: (id: string, coordinates: [number, number][], style?: PolylineStyle) => void;
  removePolyline: (id: string) => void;
  setCircle: (id: string, circle: AccuracyCircleSpec) => void;
  removeCircle: (id: string) => void;
  setClusterSource: (
    id: string,
    points: ClusterPoint[],
    onPointClick?: (pointId: string) => void
  ) => void;
  clearClusterSource: (id: string) => void;
  flyTo: (latitude: number, longitude: number, zoom?: number) => void;
  fitBounds: (points: LatLngPoint[], padding?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
};

const noop = () => undefined;

export const TransportMapContext = createContext<TransportMapApi>({
  ready: false,
  setMarker: noop,
  removeMarker: noop,
  setPolyline: noop,
  removePolyline: noop,
  setCircle: noop,
  removeCircle: noop,
  setClusterSource: noop,
  clearClusterSource: noop,
  flyTo: noop,
  fitBounds: noop,
  zoomIn: noop,
  zoomOut: noop,
});

export function useTransportMap(): TransportMapApi {
  return useContext(TransportMapContext);
}
