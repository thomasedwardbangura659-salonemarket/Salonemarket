"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import PolicyAcceptanceScreen from "@/components/policy/PolicyAcceptanceScreen";
import { isPolicyExemptPath } from "@/lib/policies";
import type { PolicyAcceptanceState } from "@/lib/policy-acceptance";

type PolicyGateProps = {
  state: PolicyAcceptanceState;
  children: ReactNode;
};

export default function PolicyGate({ state, children }: PolicyGateProps) {
  const pathname = usePathname();
  const blocked = state.required && !isPolicyExemptPath(pathname);

  useEffect(() => {
    if (!blocked) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [blocked]);

  if (!blocked) {
    return <>{children}</>;
  }

  return (
    <>
      <div
        inert
        aria-hidden="true"
        className="pointer-events-none select-none blur-[1px]"
      >
        {children}
      </div>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="policy-gate-title"
        className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-gray-50/95 p-4 backdrop-blur-sm sm:items-center sm:p-6"
      >
        <span id="policy-gate-title" className="sr-only">
          Accept the Terms and Conditions and Privacy Policy
        </span>
        <div className="my-auto w-full max-w-xl">
          <PolicyAcceptanceScreen mode={state.mode} redirectTo={null} />
        </div>
      </div>
    </>
  );
}
