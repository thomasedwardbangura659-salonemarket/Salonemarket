export type TripStatus =
  | "REQUESTED"
  | "ACCEPTED"
  | "DRIVER_EN_ROUTE"
  | "ARRIVED_AT_PICKUP"
  | "TRIP_STARTED"
  | "STOP_REACHED"
  | "TRIP_COMPLETED"
  | "CANCELLED";

export const ACTIVE_TRIP_STATUSES: TripStatus[] = [
  "ACCEPTED",
  "DRIVER_EN_ROUTE",
  "ARRIVED_AT_PICKUP",
  "TRIP_STARTED",
  "STOP_REACHED",
];

export type TransportSettings = {
  stale_after_seconds: number;
  location_stale_seconds: number;
  online_update_interval_seconds: number;
  trip_update_interval_seconds: number;
  default_radius_m: number;
  max_radius_m: number;
  max_intermediate_stops: number;
  location_retention_days: number;
  passenger_location_hours: number;
  otp_ttl_seconds: number;
  otp_max_attempts: number;
  otp_max_per_hour: number;
  session_days: number;
};

export const DEFAULT_TRANSPORT_SETTINGS: TransportSettings = {
  stale_after_seconds: 90,
  location_stale_seconds: 45,
  online_update_interval_seconds: 15,
  trip_update_interval_seconds: 4,
  default_radius_m: 5000,
  max_radius_m: 50000,
  max_intermediate_stops: 8,
  location_retention_days: 30,
  passenger_location_hours: 24,
  otp_ttl_seconds: 300,
  otp_max_attempts: 5,
  otp_max_per_hour: 5,
  session_days: 30,
};

export type TransportCategory = {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  colour: string;
  seat_capacity: number;
  sort_order: number;
  is_active: boolean;
};

export type DistrictOption = {
  id: string;
  slug: string;
  name: string;
  province: string;
};

export type NearbyDriver = {
  driver_id: string;
  display_name: string;
  category_id: string;
  category_slug: string;
  category_name: string;
  category_icon: string;
  category_colour: string;
  registration_number: string;
  vehicle_description: string | null;
  district_id: string;
  district_name: string;
  verification_status: string;
  latitude: number;
  longitude: number;
  distance_m: number | null;
  last_location_at: string;
  location_age_seconds: number;
  is_live: boolean;
};

export type RouteLeg = {
  distance_m: number;
  duration_s: number;
};

export type RouteGeometry = {
  type: "LineString";
  coordinates: [number, number][];
};

export type ComputedRoute = {
  provider: string;
  distance_m: number;
  duration_s: number;
  geometry: RouteGeometry;
  legs: RouteLeg[];
};

export type TripStopInput = {
  name: string;
  description?: string | null;
  latitude: number;
  longitude: number;
};

export type TripStop = {
  id?: string;
  sequence?: number;
  stop_type?: "pickup" | "intermediate" | "destination" | string;
  name: string;
  description?: string | null;
  latitude: number;
  longitude: number;
  arrival_status?: string;
  arrival_at?: string | null;
  completed_at?: string | null;
};

export type TripDriverSummary = {
  id: string;
  full_name: string;
  status: string;
  whatsapp_phone: string | null;
  registration_number: string | null;
  category_id: string | null;
  category_name: string | null;
  category_slug: string | null;
  category_icon: string | null;
  category_colour: string | null;
  verification_status: string | null;
};

export type DriverLocationPoint = {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  heading?: number | null;
  speed_mps?: number | null;
  recorded_at: string;
  sharing: boolean;
};

export type TripEvent = {
  event_type: string;
  actor_role: string;
  details: Record<string, unknown> | null;
  created_at: string;
};

export type TripPayload = {
  id: string;
  status: TripStatus;
  category: {
    id: string;
    slug: string;
    name: string;
    icon: string;
    colour: string;
  };
  passenger: {
    id: string;
    name: string;
    phone: string | null;
  };
  driver: TripDriverSummary | null;
  notes: string | null;
  current_stop_sequence: number;
  total_distance_m: number;
  total_duration_s: number;
  route_provider: string;
  route_geometry: RouteGeometry;
  route_legs: RouteLeg[];
  requested_at: string;
  accepted_at: string | null;
  en_route_at: string | null;
  arrived_at_pickup_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  stops: TripStop[];
  events: TripEvent[];
  driver_location: DriverLocationPoint | null;
  passenger_location: {
    latitude: number;
    longitude: number;
    accuracy_m: number | null;
    recorded_at: string;
    sharing: boolean;
  } | null;
  passenger_sharing_granted: boolean;
};

export type DriverDashboard = {
  authenticated: boolean;
  server_time: string;
  driver?: {
    id: string;
    full_name: string;
    whatsapp_phone: string;
    residential_address: string;
    district_id: string;
    district_name: string;
    status: "pending" | "verified" | "rejected" | "suspended";
    status_note: string | null;
    verified_at: string | null;
    created_at: string;
  };
  vehicle?: {
    id: string;
    registration_number: string;
    description: string | null;
    category_id: string;
    category_slug: string;
    category_name: string;
    category_icon: string;
    category_colour: string;
    photo_path: string | null;
  };
  verification?: {
    status: string;
    review_note: string | null;
    reviewed_at: string | null;
    created_at: string;
  };
  availability?: {
    is_online?: boolean;
    online_since?: string | null;
    offline_since?: string | null;
    last_heartbeat_at?: string | null;
    last_location_at?: string | null;
  };
  location?: DriverLocationPoint & { active_trip_id?: string | null } | null;
  today?: {
    completed_trips: number;
    cancelled_trips: number;
    accepted_trips: number;
    active_trips: number;
  };
  open_requests?: {
    id: string;
    status: string;
    passenger_name: string;
    notes: string | null;
    category_id: string;
    requested_at: string;
    total_distance_m: number;
    total_duration_s: number;
    pickup: { name: string; latitude: number; longitude: number } | null;
    destination: { name: string; latitude: number; longitude: number } | null;
    stop_count: number;
  }[];
  active_trip?: TripPayload | null;
  recent_trips?: {
    id: string;
    status: string;
    requested_at: string;
    completed_at: string | null;
    cancelled_at: string | null;
    passenger_name: string;
    pickup_name: string | null;
    destination_name: string | null;
  }[];
  settings?: TransportSettings;
};

export type PassengerTripSummary = {
  id: string;
  status: TripStatus;
  requested_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
  category_name: string;
  category_icon: string;
  category_colour: string;
  driver_name: string | null;
  pickup_name: string | null;
  destination_name: string | null;
  stop_count: number;
  total_distance_m: number;
  total_duration_s: number;
  passenger_sharing_granted: boolean;
};

export type AdminOverview = {
  generated_at: string;
  drivers: {
    total: number;
    pending: number;
    verified: number;
    rejected: number;
    suspended: number;
  };
  online_drivers: number;
  live_locations: number;
  trips: {
    active: number;
    requested: number;
    completed_today: number;
    cancelled_today: number;
    total: number;
  };
  reports: { open: number; reviewing: number; resolved: number };
  categories: { total: number; active: number };
  settings: TransportSettings;
};

export type AdminDriverRecord = {
  id: string;
  user_id: string;
  full_name: string;
  whatsapp_phone: string;
  residential_address: string;
  district_id: string;
  district_name: string;
  status: string;
  status_note: string | null;
  verified_at: string | null;
  created_at: string;
  vehicle: {
    id: string;
    category_id: string;
    category_slug: string;
    category_name: string;
    category_icon: string;
    category_colour: string;
    registration_number: string;
    description: string | null;
    photo_path: string | null;
  } | null;
  verification: {
    id: string;
    status: string;
    face_photo_path: string | null;
    review_note: string | null;
    reviewed_at: string | null;
    submitted_at: string;
  } | null;
  online: boolean;
  last_heartbeat_at: string | null;
  location: {
    latitude: number;
    longitude: number;
    accuracy_m: number | null;
    recorded_at: string;
    sharing: boolean;
    age_seconds: number;
  } | null;
  active_trip_id: string | null;
  suspended_account: boolean;
};

export type AdminLiveDriver = {
  driver_id: string;
  full_name: string;
  whatsapp_phone: string;
  status: string;
  district_id: string;
  district_name: string;
  category_id: string;
  category_slug: string;
  category_name: string;
  category_icon: string;
  category_colour: string;
  registration_number: string;
  online: boolean;
  sharing: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  recorded_at: string | null;
  location_age_seconds: number | null;
  is_live: boolean;
  active_trip_id: string | null;
};

export type AdminLiveTrip = {
  id: string;
  status: TripStatus;
  passenger_name: string;
  passenger_phone: string;
  driver_id: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  category_id: string;
  category_name: string;
  category_slug: string;
  category_icon: string;
  category_colour: string;
  requested_at: string;
  accepted_at: string | null;
  started_at: string | null;
  current_stop_sequence: number;
  total_distance_m: number;
  total_duration_s: number;
  route_geometry: RouteGeometry | null;
  stops: TripStop[];
  passenger_location: {
    latitude: number;
    longitude: number;
    accuracy_m: number | null;
    recorded_at: string;
    sharing: boolean;
  } | null;
};

export type AdminLiveMap = {
  generated_at: string;
  settings: TransportSettings;
  drivers: AdminLiveDriver[];
  trips: AdminLiveTrip[];
};

export type AdminTripHistoryRecord = {
  id: string;
  status: TripStatus;
  passenger_id: string;
  passenger_name: string;
  passenger_phone: string;
  driver_id: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  category_name: string;
  category_slug: string;
  requested_at: string;
  accepted_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  total_distance_m: number;
  total_duration_s: number;
  route_provider: string;
  stop_count: number;
  pickup_name: string | null;
  destination_name: string | null;
};

export type AdminLocationHistoryPoint = {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  heading: number | null;
  speed_mps: number | null;
  sharing: boolean;
  trip_id: string | null;
  recorded_at: string;
};

export type AdminLocationHistory = {
  generated_at: string;
  driver_id: string;
  driver_name: string;
  points: AdminLocationHistoryPoint[];
};

export type AdminReport = {
  id: string;
  category: string;
  description: string;
  status: string;
  resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
  reporter_id: string;
  reporter_name: string | null;
  reporter_email: string | null;
  trip_id: string | null;
  trip_status: string | null;
  driver_id: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  driver_status: string | null;
  resolved_by_name: string | null;
};

export type AdminAuditLogEntry = {
  id: string;
  admin_id: string;
  admin_name: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};
