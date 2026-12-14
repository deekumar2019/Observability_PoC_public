export type Section = 'executive' | 'support';

const ITEMS: { id: Section; label: string; href: string }[] = [
  { id: 'executive', label: 'Executive Overview', href: '#/' },
  { id: 'support', label: 'Support Engineer Console', href: '#/support/transactions' },
];

/** Top-level navigation between the two dashboards. */
export function AppNav({ current }: { current: Section }) {
  return (
    <nav aria-label="Dashboards" className="flex gap-4 border-b border-[#1d2f6e] px-4">
      {ITEMS.map((i) => (
        <a
          key={i.id}
          href={i.href}
          aria-current={i.id === current ? 'page' : undefined}
          className={`inline-block border-b-2 py-1 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc] ${i.id === current ? 'border-[#22c8dc] text-[#e8eeff]' : 'border-transparent text-[#8fa3d4] hover:text-[#e8eeff]'}`}
        >
          {i.label}
        </a>
      ))}
    </nav>
  );
}
