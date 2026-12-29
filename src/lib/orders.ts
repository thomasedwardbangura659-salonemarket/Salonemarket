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
  | "accepted"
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
  "accepted", "preparing", "awaiting_agent_assignment", "assigned",
  "ready_for_collection", "collected", "out_for_delivery",
  "delivered_awaiting_confirmation", "delivery_confirmed", "disputed", "returned", "refunded",
];

export function isOrderStatus(value: string): value is OrderStatus {
  return ORDER_STATUSES.includes(value as OrderStatus);
}

export function orderStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Awaiting seller acceptance";
    case "confirmed":
      return "Confirmed";
    case "processing":
      return "Processing";
    case "shipped":
      return "Shipped";
    case "delivered":
      return "Delivered";
    case "cancelled":
      return "Cancelled";
    case "accepted": return "Accepted";
    case "preparing": return "Preparing";
    case "awaiting_agent_assignment": return "Awaiting agent assignment";
    case "assigned": return "Agent assigned";
    case "ready_for_collection": return "Ready for collection";
    case "collected": return "Collected";
    case "out_for_delivery": return "Out for delivery";
    case "delivered_awaiting_confirmation": return "Delivered — awaiting confirmation";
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
    case "accepted":
      return "border-blue-200 bg-blue-50 text-blue-800";
    case "processing":
    case "preparing":
      return "border-indigo-200 bg-indigo-50 text-indigo-800";
    case "shipped":
    case "assigned":
    case "ready_for_collection":
    case "collected":
    case "out_for_delivery":
    case "delivered_awaiting_confirmation":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "delivered":
    case "delivery_confirmed":
      return "border-green-200 bg-green-50 text-green-800";
    case "cancelled":
    case "disputed":
    case "returned":
    case "refunded":
      return "border-red-200 bg-red-50 text-red-700";
    default:
      return "border-gray-300 bg-gray-100 text-gray-700";
  }
}

const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  pending: ["accepted", "cancelled"],
  confirmed: ["processing", "awaiting_agent_assignment", "cancelled"],
  processing: ["awaiting_agent_assignment", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
  accepted: ["preparing", "awaiting_agent_assignment", "cancelled"],
  preparing: ["awaiting_agent_assignment", "cancelled"],
  awaiting_agent_assignment: [],
  assigned: [],
  ready_for_collection: [],
  collected: [],
  out_for_delivery: [],
  delivered_awaiting_confirmation: [],
  delivery_confirmed: [],
  disputed: [],
  returned: [],
  refunded: [],
};

