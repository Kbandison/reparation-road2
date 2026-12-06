'use client';

import { ShowAssistantLink } from '@/components/assistant/show-assistant-link';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Shield } from 'lucide-react';
import { platformNavItems } from '@/lib/constants';
import { useUser } from '@/contexts/user-context';
import { canUseFamilyTree } from '@/lib/family-tree/access';

export function PlatformSidebar() {
  const pathname = usePathname();
  const { isAdmin, profile } = useUser();

  // The family tree is gated while in private testing.
  const items = platformNavItems.filter(
    (item) => item.href !== '/family-tree' || canUseFamilyTree(profile),
  );

  return (
    <aside className="hidden lg:flex w-[260px] flex-col bg-brand-card border-r border-brand-gold/[0.08] fixed left-0 top-16 bottom-0">
      <nav className="flex-1 px-3 py-4 space-y-1">
        {items.map((item) => {
          const isActive = pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-brand-gold/10 text-brand-gold'
                  : 'text-brand-muted hover:text-brand-cream hover:bg-brand-card-hover'
              }`}
            >
              <item.icon className="w-5 h-5" />
              {item.label}
            </Link>
          );
        })}

        {isAdmin && (
          <Link
            href="/admin"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
              pathname.startsWith('/admin')
                ? 'bg-brand-burgundy/10 text-brand-burgundy-light'
                : 'text-brand-muted hover:text-brand-cream hover:bg-brand-card-hover'
            }`}
          >
            <Shield className="w-5 h-5" />
            Admin Panel
          </Link>
        )}

        {/* Only there for someone who hid the assistant character. */}
        <ShowAssistantLink className="w-full px-3 py-2.5 rounded-xl text-left text-sm font-medium text-brand-gold hover:bg-brand-card-hover transition-colors" />
      </nav>
    </aside>
  );
}
