import type { Metadata } from "next";
import { redirect } from "next/navigation";
import PolicyAcceptanceScreen from "@/components/policy/PolicyAcceptanceScreen";
import { getPolicyAcceptanceState } from "@/lib/policy-acceptance";
import { ACCEPT_POLICIES_PATH } from "@/lib/policies";
import { sanitizeNextPath } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Accept Terms & Conditions — CTMarket",
  description:
    "Read and accept the CTMarket Terms & Conditions and Privacy Policy before using the marketplace.",
};

function resolveNext(raw: string | string[] | undefined, mode: "user" | "visitor") {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const fallback = mode === "user" ? "/account" : "/";
  const next = sanitizeNextPath(value, fallback);
  if (
    next === ACCEPT_POLICIES_PATH ||
    next.startsWith(`${ACCEPT_POLICIES_PATH}?`) ||
    next.startsWith(`${ACCEPT_POLICIES_PATH}/`)
  ) {
    return fallback;
  }
  return next;
}

export default async function AcceptPoliciesPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const [params, state] = await Promise.all([
    searchParams,
    getPolicyAcceptanceState(),
  ]);
  const nextPath = resolveNext(params.next, state.mode);

  if (!state.required) {
    redirect(nextPath);
  }

  return (
    <div className="flex min-h-[70vh] items-start justify-center bg-gray-50 px-4 py-8 sm:items-center sm:py-12">
      <PolicyAcceptanceScreen mode={state.mode} redirectTo={nextPath} />
    </div>
  );
}
