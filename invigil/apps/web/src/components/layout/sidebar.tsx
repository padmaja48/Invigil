'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { NavLinks } from '@/components/layout/nav-links';
import { Logo } from '@/components/brand/logo';
import { useAuth } from '@/lib/auth';
import { getNavForRole } from '@/lib/navigation';
import Link from 'next/link';

export function Sidebar() {
  const { user } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const items = getNavForRole(user?.role || 'CANDIDATE');

  return (
    <TooltipProvider delayDuration={0}>
      <motion.aside
        animate={{ width: collapsed ? 68 : 248 }}
        transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
        className="flex flex-col border-r border-border/80 bg-sidebar h-full min-h-screen lg:min-h-0 lg:h-screen lg:sticky lg:top-0 shrink-0"
      >
        <div className={cn('flex items-center h-[60px] px-4 border-b border-border/80', collapsed && 'justify-center px-2')}>
          <Logo showText={!collapsed} size={collapsed ? 'sm' : 'md'} />
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-4">
          {collapsed ? (
            <div className="space-y-1">
              {items.map((item) => {
                const Icon = item.icon;
                return (
                  <Tooltip key={item.href}>
                    <TooltipTrigger asChild>
                      <Link
                        href={item.href}
                        className="flex items-center justify-center rounded-lg p-2.5 text-muted-foreground hover:bg-background hover:text-foreground transition-colors"
                      >
                        <Icon className="h-4 w-4" />
                      </Link>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="text-xs">{item.label}</TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          ) : (
            <NavLinks />
          )}
        </div>

        <div className="p-2 border-t border-border/80 hidden lg:block">
          <Button
            variant="ghost"
            size="sm"
            className={cn('w-full text-muted-foreground h-8', collapsed ? 'px-0' : 'justify-start text-xs')}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <><ChevronLeft className="h-4 w-4 mr-2" /> Collapse</>}
          </Button>
        </div>
      </motion.aside>
    </TooltipProvider>
  );
}
