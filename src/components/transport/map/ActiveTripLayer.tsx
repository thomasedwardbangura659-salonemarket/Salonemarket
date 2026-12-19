"use client";

import { useEffect } from "react";
import { locationAgeSeconds } from "@/lib/transport/geo";
import type { TripPayload } from "@/lib/transport/types";
import DestinationMarker from "./DestinationMarker";
import IntermediateStopMarker from "./IntermediateStopMarker";
import { useTransportMap } from "./map-context";
import PassengerLocationMarker from "./PassengerLocationMarker";
import PickupMarker from "./PickupMarker";
import RoutePolyline from "./RoutePolyline";

export type ActiveTripLayerProps = {
  trip: TripPayload;
  role: "passenger" | "driver" | "admin";
  staleAfterSeconds?: number;
  onStopClick?: (sequence: number) => void;
};

function TripDriverMarker({
  trip,
  staleAfterSeconds,
}: {
  trip: TripPayload;
  staleAfterSeconds: number;
}) {
  const api = useTransportMap();
  const driver = trip.driver;
  const location = trip.driver_location;
  const driverId = driver?.id ?? null;
  const markerId = `driver:${driverId ?? "trip"}`;
  const hasLocation = Boolean(driverId && location);
  const latitude = location?.latitude ?? 0;
  const longitude = location?.longitude ?? 0;
  const stale = location
    ? locationAgeSeconds(location.recorded_at) > staleAfterSeconds
    : true;
  const colour = driver?.category_colour ?? "#f97316";
  const icon = driver?.category_icon ?? "car";
  const name = driver?.full_name ?? "Driver";
  const registration = driver?.registration_number ?? "";

  useEffect(() => {
    if (!hasLocation || !driverId) return;
    api.setMarker({
      id: markerId,
      kind: "driver",
      latitude,
      longitude,
      colour,
      icon,
      title: `${name}${registration ? ` · ${registration}` : ""}`,
      stale,
    });
  }, [
    api,
    hasLocation,
    driverId,
    markerId,
    latitude,
    longitude,
    colour,
    icon,
    name,
    registration,
    stale,
  ]);

  useEffect(() => {
    if (hasLocation) return;
    api.removeMarker(markerId);
  }, [api, hasLocation, markerId]);

  useEffect(() => {
    return () => api.removeMarker(markerId);
  }, [api, markerId]);

  return null;
}

export default function ActiveTripLayer({
  trip,
  role,
  staleAfterSeconds = 90,
  onStopClick,
}: ActiveTripLayerProps) {
  const stops = Array.isArray(trip.stops) ? trip.stops : [];
  const coordinates = trip.route_geometry?.coordinates ?? [];
  const currentSequence = trip.current_stop_sequence;
  const trackingStops =
    trip.status === "TRIP_STARTED" || trip.status === "STOP_REACHED";

  const passengerLocation =
    role !== "passenger" &&
    trip.passenger_sharing_granted &&
    trip.passenger_location?.sharing
      ? trip.passenger_location
      : null;

  return (
    <>
      <RoutePolyline
        id={`trip-route:${trip.id}`}
        coordinates={coordinates}
        colour="#f97316"
        width={5}
      />
      {stops.map((stop, index) => {
        const sequence = stop.sequence ?? index;
        const stopId = stop.id ?? String(sequence);
        const selected = trackingStops && sequence === currentSequence;
        const handleClick = onStopClick ? () => onStopClick(sequence) : undefined;
        const title = stop.name || `Stop ${sequence + 1}`;

        if (sequence === 0 || index === 0) {
          return (
            <PickupMarker
              key={`stop-${stopId}`}
              id={`${trip.id}:${stopId}`}
              latitude={stop.latitude}
              longitude={stop.longitude}
              label="A"
              title={`Pickup: ${title}`}
              selected={selected}
              onClick={handleClick}
            />
          );
        }
        if (stop.stop_type === "destination" || index === stops.length - 1) {
          return (
            <DestinationMarker
              key={`stop-${stopId}`}
              id={`${trip.id}:${stopId}`}
              latitude={stop.latitude}
              longitude={stop.longitude}
              label="B"
              title={`Destination: ${title}`}
              selected={selected}
              onClick={handleClick}
            />
          );
        }
        return (
          <IntermediateStopMarker
            key={`stop-${stopId}`}
            id={`${trip.id}:${stopId}`}
            latitude={stop.latitude}
            longitude={stop.longitude}
            label={String(sequence + 1)}
            title={`Stop ${sequence + 1}: ${title}`}
            selected={selected}
            onClick={handleClick}
          />
        );
      })}
      <TripDriverMarker trip={trip} staleAfterSeconds={staleAfterSeconds} />
      {passengerLocation ? (
        <PassengerLocationMarker
          id={`trip:${trip.id}`}
          latitude={passengerLocation.latitude}
          longitude={passengerLocation.longitude}
          accuracyM={passengerLocation.accuracy_m}
        />
      ) : null}
    </>
  );
}
