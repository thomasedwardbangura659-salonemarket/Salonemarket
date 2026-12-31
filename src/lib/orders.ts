import type { FormState } from "@/lib/account-types";

export type CheckoutState = FormState & { orderId?: string };

export const initialCheckoutState: CheckoutState = {
  status: "idle",
  message: "",
};

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "rejected"
  | "preparing"
  | "awaiting_agent_assignment"
  | "assigned"
  | "ready_for_collection"
  | "collected"
  | "out_for_delivery"
  | "delivered_awaiting_confirmation"
  | "delivery_confirmed"
  | "disputed"
  | "returned"
  | "refunded";

export const ORDER_STATUSES: OrderStatus[] = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "rejected",
  "preparing",
  "awaiting_agent_assignment",
  "assigned",
  "ready_for_collection",
  "collected",
  "out_for_delivery",
  "delivered_awaiting_confirmation",
  "delivery_confirmed",
  "disputed",
  "returned",
  "refunded",
];

export function isOrderStatus(value: string): value is OrderStatus {
  return ORDER_STATUSES.includes(value as OrderStatus);
}

export function orderStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Awaiting seller acceptance";
    case "confirmed":
      return "Accepted";
    case "processing":
      return "Processing";
    case "shipped":
      return "Shipped";
    case "delivered":
      return "Delivered";
    case "cancelled":
      return "Cancelled";
    case "rejected": return "Rejected";
    case "preparing": return "Preparing";
    case "awaiting_agent_assignment": return "Awaiting delivery agent";
    case "assigned": return "Agent assigned";
    case "ready_for_collection": return "Ready for collection";
    case "collected": return "Collected";
    case "out_for_delivery": return "Out for delivery";
    case "delivered_awaiting_confirmation": return "Delivered — awaiting buyer confirmation";
    case "delivery_confirmed": return "Delivery confirmed";
    case "disputed": return "Disputed";
    case "returned": return "Returned";
    case "refunded": return "Refunded";
    default:
      return status;
  }
}

export function orderStatusClassName(status: string): string {
  switch (status) {
    case "confirmed":
      return "border-blue-200 bg-blue-50 text-blue-800";
    case "processing":
      return "border-indigo-200 bg-indigo-50 text-indigo-800";
    case "shipped":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "delivered":
      return "border-green-200 bg-green-50 text-green-800";
    case "cancelled":
      return "border-red-200 bg-red-50 text-red-700";
    default:
      return "border-gray-300 bg-gray-100 text-gray-700";
  }
}

const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
  rejected: [], preparing: ["assigned"], awaiting_agent_assignment: ["assigned"],
  assigned: ["ready_for_collection"], ready_for_collection: ["collected"],
  collected: ["out_for_delivery"], out_for_delivery: ["delivered_awaiting_confirmation"],
  delivered_awaiting_confirmation: [], delivery_confirmed: [], disputed: [], returned: [], refunded: [],
};

export function nextOrderStatuses(status: string): OrderStatus[] {
  return isOrderStatus(status) ? NEXT_STATUSES[status] : [];
}

export function formatOrderMoney(value: number | string): string {
  const amount = typeof value === "number" ? value : Number(value);
  const safe = Number.isFinite(amount) ? amount : 0;
  return `Le ${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatOrderDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function shortOrderId(id: string): string {
  return id.length > 8 ? id.slice(0, 8).toUpperCase() : id.toUpperCase();
}

export type OrderRecord = {
  id: string;
  buyer_id: string;
  seller_id: string;
  delivery_agent_id?: string | null;
  status: string;
  currency: string;
  subtotal: number | string;
  delivery_fee: number | string;
  total: number | string;
  contact_name: string | null;
  contact_phone: string | null;
  delivery_district_id: string | null;
  delivery_locality_id: string | null;
  delivery_address: string | null;
  buyer_note: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderItemRecord = {
  id: string;
  order_id: string;
  listing_id: string;
  seller_id: string;
  title_snapshot: string;
  price_snapshot: number | string;
  quantity: number;
  line_total: number | string;
};

export type OrderEventRecord = {
  id: number;
  order_id: string;
  status: string;
  note: string | null;
  created_by: string | null;
  created_at: string;
};
