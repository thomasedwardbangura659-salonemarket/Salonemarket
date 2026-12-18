import { orderStatusClassName, orderStatusLabel } from "@/lib/orders";

export default function OrderStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${orderStatusClassName(
        status
      )}`}
    >
      {orderStatusLabel(status)}
    </span>
  );
}
