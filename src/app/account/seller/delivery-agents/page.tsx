import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { FormAlert } from "@/components/account/FormAlert";
import DeliveryAgentsManager from "./DeliveryAgentsManager";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Delivery Agents — CITYMarket",
  description: "Manage your CITYMarket marketplace delivery agents.",
};

export default async function SellerDeliveryAgentsPage() {
  const { user } = await requireUser("/account/seller/delivery-agents");
  const admin = createSupabaseAdminClient();
  if (!admin) return <FormAlert tone="warning">Delivery management is not configured yet. No agent information has been changed.</FormAlert>;
  const { data, error } = await admin.from("seller_delivery_agents")
    .select("id,full_name,whatsapp_phone,residential_address,date_of_birth,status,created_at,activated_at")
    .eq("seller_user_id", user.id).order("created_at", { ascending: false });
  if (error) return <FormAlert tone="warning">Delivery agent records are not available yet. The database migration must be reviewed and applied before this section can be used.</FormAlert>;
  return <DeliveryAgentsManager initialAgents={data ?? []} />;
}
