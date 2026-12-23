import Link from "next/link";
import { getSessionUser } from "@/lib/auth";

type StartShoppingLinkProps = {
  className: string;
  label?: string;
  nextPath?: string;
};

export default async function StartShoppingLink({
  className,
  label = "Start Shopping",
  nextPath = "/products",
}: StartShoppingLinkProps) {
  const { user } = await getSessionUser();
  const href = user
    ? nextPath
    : `/login?next=${encodeURIComponent(nextPath)}`;

  return (
    <Link href={href} className={className}>
      {label}
    </Link>
  );
}
