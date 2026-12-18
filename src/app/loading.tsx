import Image from "next/image";

export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[60vh] flex-col items-center justify-center gap-4 bg-white px-4"
    >
      <Image
        src="/brand/ctmarket-logo.png"
        alt="CTMarket"
        width={1536}
        height={1024}
        sizes="160px"
        priority
        className="h-16 w-auto animate-pulse object-contain"
      />
      <p className="text-sm font-medium text-muted">Loading CTMarket…</p>
    </div>
  );
}
