'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { getNavSections } from '@/lib/navigation';
import { Badge } from '@/components/ui/badge';

export function NavLinks({ collapsed = false }: { collapsed?: boolean }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const sections = getNavSections(user?.role || 'CANDIDATE');

  return (
    <nav className="space-y-6">
      {sections.map((section) => (
        <div key={section.title}>
          {!collapsed && (
            <p className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">
              {section.title}
            </p>
          )}
          <div className="space-y-0.5">
            {section.items.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (item.href !== '/dashboard' && pathname.startsWith(item.href + '/'));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] transition-colors duration-150',
                    active
                      ? 'nav-active pl-4'
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/60',
                    collapsed && 'justify-center px-2 pl-2',
                  )}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', active && 'text-primary')} strokeWidth={active ? 2.25 : 2} />
                  {!collapsed && (
                    <>
                      <span className="truncate flex-1">{item.label}</span>
                      {item.badge && (
                        <Badge variant="live" className="text-[9px] px-1.5 py-0 h-4 font-semibold">
                          {item.badge}
                        </Badge>
                      )}
                    </>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
