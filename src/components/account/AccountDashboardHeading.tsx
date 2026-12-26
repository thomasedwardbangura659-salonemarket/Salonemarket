"use client";

import { usePathname } from "next/navigation";

export default function AccountDashboardHeading() {
  const pathname = usePathname();
  const isSellerArea = pathname.startsWith("/account/seller");
  const heading = isSellerArea ? "Seller Dashboard" : "Buyer Dashboard";

  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
        CITYMarket · {isSellerArea ? "Seller area" : "Buyer area"}
      </p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight">{heading}</h1>
    </>
  );
}
