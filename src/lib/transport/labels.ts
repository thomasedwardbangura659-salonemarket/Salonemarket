import type { TripStatus } from "./types";

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  REQUESTED: "Requested",
  ACCEPTED: "Driver accepted",
  DRIVER_EN_ROUTE: "Driver on the way",
  ARRIVED_AT_PICKUP: "Driver arrived at pickup",
  TRIP_STARTED: "Trip in progress",
  STOP_REACHED: "Stop reached",
  TRIP_COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export function tripStatusLabel(status: string | null | undefined): string {
  if (!status) return "Unknown";
  return TRIP_STATUS_LABELS[status as TripStatus] ?? status;
}

export function tripStatusTone(status: string | null | undefined): string {
  switch (status) {
    case "REQUESTED":
      return "bg-amber-100 text-amber-900";
    case "ACCEPTED":
    case "DRIVER_EN_ROUTE":
    case "ARRIVED_AT_PICKUP":
      return "bg-blue-100 text-blue-900";
    case "TRIP_STARTED":
    case "STOP_REACHED":
      return "bg-orange-100 text-orange-900";
    case "TRIP_COMPLETED":
      return "bg-green-100 text-green-900";
    case "CANCELLED":
      return "bg-red-100 text-red-900";
    default:
      return "bg-gray-100 text-gray-800";
  }
}

export function driverStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "verified":
      return "Verified";
    case "pending":
      return "Pending verification";
    case "rejected":
      return "Rejected";
    case "suspended":
      return "Suspended";
    default:
      return status ?? "Unknown";
  }
}

export function driverStatusTone(status: string | null | undefined): string {
  switch (status) {
    case "verified":
      return "bg-green-100 text-green-900";
    case "pending":
      return "bg-amber-100 text-amber-900";
    case "rejected":
      return "bg-red-100 text-red-900";
    case "suspended":
      return "bg-red-100 text-red-900";
    default:
      return "bg-gray-100 text-gray-800";
  }
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function eventTypeLabel(eventType: string): string {
  const normalized = eventType.toLowerCase();
  const map: Record<string, string> = {
    trip_requested: "Trip requested",
    requested: "Trip requested",
    trip_accepted: "Driver accepted",
    accepted: "Driver accepted",
    driver_en_route: "Driver on the way",
    en_route: "Driver on the way",
    arrived_at_pickup: "Driver arrived at pickup",
    arrived_pickup: "Driver arrived at pickup",
    trip_started: "Trip started",
    start_trip: "Trip started",
    stop_reached: "Stop reached",
    arrive_stop: "Stop reached",
    stop_completed: "Stop completed",
    complete_stop: "Stop completed",
    trip_completed: "Trip completed",
    complete_trip: "Trip completed",
    trip_cancelled: "Trip cancelled",
    cancelled: "Trip cancelled",
  };
  return map[normalized] ?? eventType.replace(/_/g, " ");
}
