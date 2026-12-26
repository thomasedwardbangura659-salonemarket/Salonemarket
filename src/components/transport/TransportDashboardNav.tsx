import Link from "next/link";
import SignOutButton from "@/components/account/SignOutButton";

const links = [
  { href: "/products", label: "Browse Products" },
  { href: "/account", label: "My Account" },
  { href: "/transport", label: "Transport Home" },
  { href: "/transport/passenger-dashboard", label: "My Trips" },
  { href: "/transport/driver-dashboard", label: "Driver Dashboard" },
];

export default function TransportDashboardNav({ showSignOut = false }: { showSignOut?: boolean }) {
  const buttonClass = "inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-bold text-gray-900 shadow-sm transition-colors hover:border-orange-500 hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500";
  return (
    <nav aria-label="Transport dashboard navigation" className="mx-auto max-w-4xl px-4 pt-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap gap-2 rounded-2xl border border-orange-200 bg-white p-3 shadow-sm">
        {links.map((link) => <Link key={link.href} href={link.href} className={buttonClass}>{link.label}</Link>)}
        {showSignOut ? <SignOutButton className={`${buttonClass} border-red-300 text-red-700 hover:border-red-500 hover:bg-red-50`} /> : null}
      </div>
    </nav>
  );
}
