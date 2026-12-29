export default function OrderNotifications({ notifications }: { notifications: { id: string; title: string; body: string; created_at: string }[] }) {
  if (!notifications.length) return null;
  return <section className="rounded-xl border border-border bg-white p-4 sm:p-5">
    <h2 className="text-base font-semibold">Order notifications</h2>
    <ul className="mt-2 divide-y divide-border">
      {notifications.map(item => <li key={item.id} className="py-2.5">
        <p className="text-sm font-semibold">{item.title}</p>
        <p className="mt-0.5 text-sm text-muted">{item.body}</p>
        <p className="mt-1 text-xs text-muted">{new Date(item.created_at).toLocaleString("en-GB")}</p>
      </li>)}
    </ul>
  </section>;
}
