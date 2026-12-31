import { redirect } from "next/navigation";
import { getDeliveryAgentSession } from "@/lib/seller-delivery-agents/session";
import DeliveryAgentDashboard from "./DeliveryAgentDashboard";

export const dynamic = "force-dynamic";

export default async function DeliveryAgentDashboardPage() {
  const session = await getDeliveryAgentSession();
  if (!session) redirect("/delivery-agent/login");
  return <DeliveryAgentDashboard agent={{ full_name: session.agent.full_name, whatsapp_phone: session.agent.whatsapp_phone }} />;
}
