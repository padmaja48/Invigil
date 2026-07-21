'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronDown, LogOut, Menu, Plus, Search, Settings, User, Command } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, NotificationRow } from '@/lib/api';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { NavLinks } from '@/components/layout/nav-links';
import { Logo } from '@/components/brand/logo';

export function TopBar() {
  const { user, token, logout } = useAuth();
  const qc = useQueryClient();
  const initials = user?.name?.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase() || 'U';

  const { data: unread } = useQuery({
    queryKey: ['notifications-unread'],
    queryFn: () => api.unreadNotifications(token!),
    enabled: !!token,
    refetchInterval: 30000,
  });

  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications-dropdown'],
    queryFn: () => api.notifications(token!),
    enabled: !!token,
  });

  const markReadMut = useMutation({
    mutationFn: (id: string) => api.markNotificationRead(token!, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['notifications-unread'] });
      qc.invalidateQueries({ queryKey: ['notifications-dropdown'] });
    },
  });

  const recent = (notifications as NotificationRow[]).slice(0, 5);
  const unreadCount = unread?.count ?? 0;

  return (
    <header className="sticky top-0 z-40 flex h-[60px] items-center gap-3 border-b border-border/80 bg-background/90 backdrop-blur-md px-4 lg:px-6">
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="lg:hidden text-muted-foreground">
            <Menu className="h-[18px] w-[18px]" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="p-0 w-[248px] flex flex-col bg-sidebar">
          <div className="h-[60px] px-4 flex items-center border-b border-border/80">
            <Logo size="md" />
          </div>
          <div className="flex-1 overflow-y-auto px-2 py-4"><NavLinks /></div>
        </SheetContent>
      </Sheet>

      <button
        type="button"
        className="hidden md:flex items-center gap-2 h-9 flex-1 max-w-sm px-3 rounded-lg border border-border/80 bg-background-secondary/50 text-sm text-muted-foreground hover:border-border transition-colors"
      >
        <Search className="h-3.5 w-3.5 shrink-0" />
        <span className="flex-1 text-left">Search workspace…</span>
        <kbd className="hidden lg:inline-flex h-5 items-center gap-0.5 rounded border border-border/80 bg-background px-1.5 text-[10px] font-medium text-muted-foreground">
          <Command className="h-2.5 w-2.5" />K
        </kbd>
      </button>

      <div className="flex items-center gap-1.5 ml-auto">
        <Link href="/dashboard/organizations">
          <Button variant="outline" size="sm" className="hidden sm:flex h-9 gap-1.5 text-xs font-medium border-border/80 bg-background">
            Invigil Demo
            <ChevronDown className="h-3 w-3 text-muted-foreground" />
          </Button>
        </Link>

        <Link href="/dashboard/assessments">
          <Button size="sm" className="hidden sm:flex h-9 text-xs font-medium">
            <Plus className="h-3.5 w-3.5 mr-1" /> Create
          </Button>
        </Link>

        <div className="w-px h-5 bg-border/80 mx-1 hidden sm:block" />

        <ThemeToggle />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="relative text-muted-foreground">
              <Bell className="h-[18px] w-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 h-4 min-w-4 px-0.5 rounded-full bg-primary text-[9px] font-bold text-primary-foreground flex items-center justify-center ring-2 ring-background">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80">
            <DropdownMenuLabel className="flex items-center justify-between text-sm">
              Notifications
              {unreadCount > 0 && <Badge variant="secondary" className="text-[10px]">{unreadCount}</Badge>}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {recent.length === 0 && (
              <DropdownMenuItem disabled className="text-muted-foreground text-sm">No notifications</DropdownMenuItem>
            )}
            {recent.map((n) => (
              <DropdownMenuItem
                key={n.id}
                className="flex flex-col items-start gap-0.5 py-2.5 cursor-pointer"
                onClick={() => !n.read && markReadMut.mutate(n.id)}
              >
                <span className={`text-[13px] font-medium leading-snug ${!n.read ? '' : 'text-muted-foreground'}`}>{n.message}</span>
                <span className="text-[11px] text-muted-foreground">{new Date(n.sentAt).toLocaleString()}</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/dashboard/notifications" className="text-center text-sm w-full">View all</Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex items-center gap-2 rounded-lg pl-1 pr-2 py-1 hover:bg-accent transition-colors">
              <Avatar className="h-8 w-8 ring-1 ring-border/80">
                <AvatarFallback className="text-[11px] font-semibold bg-primary/10 text-primary">{initials}</AvatarFallback>
              </Avatar>
              <span className="hidden sm:inline text-[13px] font-medium max-w-[100px] truncate">{user?.name}</span>
              <ChevronDown className="h-3 w-3 text-muted-foreground hidden sm:block" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <p className="text-sm font-medium">{user?.name}</p>
              <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-sm" disabled><User className="h-3.5 w-3.5 mr-2" /> Profile</DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/dashboard/settings" className="text-sm flex items-center"><Settings className="h-3.5 w-3.5 mr-2" /> Settings</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} className="text-sm text-destructive focus:text-destructive">
              <LogOut className="h-3.5 w-3.5 mr-2" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
