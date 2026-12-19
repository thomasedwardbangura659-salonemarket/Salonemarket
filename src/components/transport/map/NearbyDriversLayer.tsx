"use client";

import { useEffect, useRef } from "react";
import { safeHexColour } from "@/lib/transport/icons";
import type { NearbyDriver } from "@/lib/transport/types";
import DriverLocationMarker from "./DriverLocationMarker";
import { useTransportMap } from "./map-context";

function ClusterPoints({
  drivers,
  onSelectDriver,
}: {
  drivers: NearbyDriver[];
  onSelectDriver?: (driverId: string) => void;
}) {
  const api = useTransportMap();
  const selectRef = useRef(onSelectDriver);
  useEffect(() => {
    selectRef.current = onSelectDriver;
  });

  useEffect(() => {
    api.setClusterSource(
      "nearby-drivers",
      drivers.map((driver) => ({
        id: driver.driver_id,
        latitude: driver.latitude,
        longitude: driver.longitude,
        colour: safeHexColour(driver.category_colour),
        title: `${driver.display_name} · ${driver.registration_number}`,
      })),
      (driverId) => selectRef.current?.(driverId)
    );
  }, [api, drivers]);

  useEffect(() => {
    return () => api.clearClusterSource("nearby-drivers");
  }, [api]);

  return null;
}

export default function NearbyDriversLayer({
  drivers,
  selectedDriverId = null,
  onSelectDriver,
  clustered,
}: {
  drivers: NearbyDriver[];
  selectedDriverId?: string | null;
  onSelectDriver?: (driverId: string) => void;
  clustered?: boolean;
}) {
  const useClusters = clustered ?? drivers.length > 12;

  if (useClusters) {
    return <ClusterPoints drivers={drivers} onSelectDriver={onSelectDriver} />;
  }

  return (
    <>
      {drivers.map((driver) => (
        <DriverLocationMarker
          key={driver.driver_id}
          driver={driver}
          selected={selectedDriverId === driver.driver_id}
          onClick={onSelectDriver ? () => onSelectDriver(driver.driver_id) : undefined}
        />
      ))}
    </>
  );
}
