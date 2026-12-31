import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import SellerDeliveryPricingForm from "@/components/account/SellerDeliveryPricingForm";

export const metadata: Metadata = {
  title: "Delivery Pricing — CITYMarket",
  description: "Set the flat delivery fee shown to buyers at checkout.",
};

export default async function SellerDeliveryPricingPage() {
  await requireUser("/account/seller/delivery-pricing");
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Delivery pricing</h1>
        <p className="mt-1 text-sm text-muted">Choose the delivery charge buyers will see before placing an order.</p>
      </div>
      <SellerDeliveryPricingForm />
    </div>
  );
}
