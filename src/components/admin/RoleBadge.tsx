const styles: Record<string, string> = {
  founder: "border-primary/30 bg-primary-light text-primary-dark",
  admin: "border-blue-200 bg-blue-50 text-blue-800",
  staff: "border-gray-300 bg-gray-100 text-gray-700",
  support: "border-amber-200 bg-amber-50 text-amber-800",
};

export function roleLabel(role: string): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export default function RoleBadge({ role }: { role: string }) {
  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        styles[role] ?? styles.staff
      }`}
    >
      {roleLabel(role)}
    </span>
  );
}
