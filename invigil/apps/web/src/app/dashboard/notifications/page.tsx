'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Mail } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, NotificationPreference, NotificationRow } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/dashboard/empty-state';

export default function NotificationsPage() {
  const { token } = useAuth();
  const qc = useQueryClient();

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.notifications(token!),
    enabled: !!token,
  });

  const { data: preferences = [], isLoading: prefsLoading } = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: () => api.notificationPreferences(token!),
    enabled: !!token,
  });

  const prefsMut = useMutation({
    mutationFn: (prefs: { category: string; email?: boolean; inApp?: boolean }[]) =>
      api.updateNotificationPreferences(token!, prefs),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notification-preferences'] }),
  });

  const markAllMut = useMutation({
    mutationFn: () => api.markAllNotificationsRead(token!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['notifications-unread'] });
      qc.invalidateQueries({ queryKey: ['notifications-dropdown'] });
    },
  });

  const markMut = useMutation({
    mutationFn: (id: string) => api.markNotificationRead(token!, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['notifications-unread'] });
      qc.invalidateQueries({ queryKey: ['notifications-dropdown'] });
    },
  });

  const rows = items as NotificationRow[];
  const prefs = preferences as NotificationPreference[];
  const unread = rows.filter((n) => !n.read).length;

  function updatePreference(pref: NotificationPreference, field: 'email' | 'inApp', value: boolean) {
    prefsMut.mutate([{ category: pref.category, email: field === 'email' ? value : pref.email, inApp: field === 'inApp' ? value : pref.inApp }]);
  }

  return (
    <DashboardShell>
      <PageHeader
        title="Notifications"
        description="In-app alerts for exam events, results, and proctoring"
        breadcrumbs={[{ label: 'Notifications' }]}
        actions={
          unread > 0 ? (
            <Button variant="outline" size="sm" onClick={() => markAllMut.mutate()}>
              <CheckCheck className="h-4 w-4 mr-1.5" /> Mark all read
            </Button>
          ) : undefined
        }
      />

      <Card className="mb-6">
        <CardContent className="p-6">
          <div className="mb-4 flex items-center gap-2">
            <Mail className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Preferences</h2>
          </div>
          {prefsLoading ? (
            <div className="h-20 rounded-lg bg-muted animate-pulse" />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {prefs.map((pref) => (
                <div key={pref.category} className="rounded-lg border p-4">
                  <div className="mb-3">
                    <p className="text-sm font-medium">{pref.label}</p>
                    <p className="text-xs text-muted-foreground">{pref.description}</p>
                  </div>
                  <div className="flex gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pref.email}
                        onChange={(e) => updatePreference(pref, 'email', e.target.checked)}
                      />
                      Email
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pref.inApp}
                        onChange={(e) => updatePreference(pref, 'inApp', e.target.checked)}
                      />
                      In-app
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {isLoading && <div className="h-32 rounded-xl border animate-pulse bg-card" />}

      {!isLoading && rows.length === 0 && (
        <Card>
          <EmptyState icon={Bell} title="No notifications" description="Alerts appear here when exams are submitted, graded, or flagged." />
        </Card>
      )}

      <div className="space-y-2">
        {rows.map((n) => (
          <Card key={n.id} className={!n.read ? 'border-primary/30 bg-primary/5' : ''}>
            <CardContent className="p-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <Badge variant="outline" className="text-[10px]">{n.type.replace(/_/g, ' ')}</Badge>
                  {!n.read && <span className="h-2 w-2 rounded-full bg-primary" />}
                </div>
                <p className="text-sm">{n.message}</p>
                <p className="text-xs text-muted-foreground mt-1">{new Date(n.sentAt).toLocaleString()}</p>
              </div>
              {!n.read && (
                <Button variant="ghost" size="sm" onClick={() => markMut.mutate(n.id)}>Mark read</Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </DashboardShell>
  );
}
