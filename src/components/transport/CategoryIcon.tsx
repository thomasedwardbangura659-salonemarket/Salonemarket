import { categoryIconMarkup, normalizeCategoryIcon } from "@/lib/transport/icons";

export default function CategoryIcon({
  icon,
  className = "h-5 w-5",
  strokeWidth = 1.8,
}: {
  icon: string | null | undefined;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: categoryIconMarkup(normalizeCategoryIcon(icon)) }}
    />
  );
}
