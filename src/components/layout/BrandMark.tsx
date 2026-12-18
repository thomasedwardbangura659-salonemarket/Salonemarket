import Image from "next/image";
import Link from "next/link";

export default function BrandMark({
  className = "h-12 w-auto",
  priority = false,
}: {
  className?: string;
  priority?: boolean;
}) {
  return (
    <Link
      href="/"
      aria-label="CTMarket home"
      className="inline-flex w-fit items-center"
    >
      <Image
        src="/brand/ctmarket-logo.png"
        alt="CTMarket — Buy • Sell • Discover"
        width={1536}
        height={1024}
        sizes="160px"
        priority={priority}
        className={`object-contain ${className}`}
      />
    </Link>
  );
}
