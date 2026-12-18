import type { ReactNode } from "react";
import SellerTabs from "@/components/account/SellerTabs";

export default function SellerSectionLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="space-y-4">
      <SellerTabs />
      {children}
    </div>
  );
}
