'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Settings, Trash2, Webhook } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, WebhookRow, DepartmentRow, AuditLogRow, WebhookDeliveryRow } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

const WEBHOOK_EVENTS = ['exam.submitted', 'result.published', 'proctor.alert', 'session.live'];

export default function SettingsPage() {
  const { token, user } = useAuth();
  const qc = useQueryClient();
  const isAdmin = user?.role === 'SUPER_ADMIN';
  const [retention, setRetention] = useState('');
  const [ipList, setIpList] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEvents, setWebhookEvents] = useState<string[]>(['exam.submitted']);
  const [deptName, setDeptName] = useState('');

  const { data: policies } = useQuery({
    queryKey: ['settings-policies'],
    queryFn: () => api.settingsPolicies(token!),
    enabled: !!token && isAdmin,
  });

  const { data: webhooks = [] } = useQuery({
    queryKey: ['webhooks'],
    queryFn: () => api.webhooks(token!),
    enabled: !!token && isAdmin,
  });

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: () => api.departments(token!),
    enabled: !!token,
  });

  const { data: logs = [] } = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => api.auditLogs(token!),
    enabled: !!token && isAdmin,
  });

  const { data: deliveries = [] } = useQuery({
    queryKey: ['webhook-deliveries'],
    queryFn: () => api.webhookDeliveries(token!),
    enabled: !!token && isAdmin,
  });

  const policyMut = useMutation({
    mutationFn: () => api.updateSettingsPolicies(token!, {
      retentionDays: retention ? Number(retention) : undefined,
      ipAllowlist: ipList ? ipList.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['settings-policies'] }),
  });

  const webhookMut = useMutation({
    mutationFn: () => api.createWebhook(token!, { url: webhookUrl, events: webhookEvents }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['webhooks'] }); setWebhookUrl(''); },
  });

  const deleteWebhookMut = useMutation({
    mutationFn: (id: string) => api.deleteWebhook(token!, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['webhooks'] }),
  });

  const deptMut = useMutation({
    mutationFn: () => api.createDepartment(token!, deptName),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['departments'] }); setDeptName(''); },
  });

  return (
    <DashboardShell>
      <PageHeader title="Settings" description="Policies, webhooks, departments, and audit logs" breadcrumbs={[{ label: 'Settings' }]} />

      {isAdmin && policies && (
        <Card className="mb-6">
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Settings className="h-4 w-4" /> Session policies</CardTitle></CardHeader>
          <CardContent className="grid md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Data retention (days)</Label>
              <Input type="number" placeholder={String(policies.retentionDays)} value={retention} onChange={(e) => setRetention(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>IP allowlist (comma-separated)</Label>
              <Input placeholder={policies.ipAllowlist.join(', ') || '0.0.0.0/0'} value={ipList} onChange={(e) => setIpList(e.target.value)} />
            </div>
            <Button onClick={() => policyMut.mutate()} disabled={policyMut.isPending}>Save policies</Button>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2 mb-6">
        <Card>
          <CardHeader><CardTitle className="text-base">Departments</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {(departments as DepartmentRow[]).map((d) => (
              <div key={d.id} className="flex justify-between text-sm p-3 rounded-lg border">
                <span className="font-medium">{d.name}</span>
                <span className="text-muted-foreground">{d._count.users} users</span>
              </div>
            ))}
            {isAdmin && (
              <div className="flex gap-2 pt-2">
                <Input placeholder="Department name" value={deptName} onChange={(e) => setDeptName(e.target.value)} />
                <Button onClick={() => deptMut.mutate()} disabled={!deptName}>Add</Button>
              </div>
            )}
          </CardContent>
        </Card>

        {isAdmin && (
          <Card>
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><Webhook className="h-4 w-4" /> Webhooks</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {(webhooks as WebhookRow[]).map((w) => (
                <div key={w.id} className="p-3 rounded-lg border text-sm">
                  <div className="flex justify-between items-start gap-2">
                    <p className="font-mono text-xs truncate flex-1">{w.url}</p>
                    <Button variant="ghost" size="sm" onClick={() => deleteWebhookMut.mutate(w.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {w.events.map((e) => <Badge key={e} variant="outline" className="text-[10px]">{e}</Badge>)}
                  </div>
                </div>
              ))}
              <div className="space-y-2 pt-2 border-t">
                <Input placeholder="https://your-server.com/webhook" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                  {WEBHOOK_EVENTS.map((e) => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => setWebhookEvents((prev) => prev.includes(e) ? prev.filter((x) => x !== e) : [...prev, e])}
                      className={`text-xs px-2 py-1 rounded border ${webhookEvents.includes(e) ? 'bg-primary/10 border-primary' : ''}`}
                    >
                      {e}
                    </button>
                  ))}
                </div>
                <Button size="sm" onClick={() => webhookMut.mutate()} disabled={!webhookUrl}>Add webhook</Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {isAdmin && (
        <Card className="mb-6">
          <CardHeader><CardTitle className="text-base">Webhook deliveries</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-48 overflow-y-auto">
            {(deliveries as WebhookDeliveryRow[]).length === 0 && (
              <p className="text-sm text-muted-foreground">Deliveries appear when exams are submitted or results published</p>
            )}
            {(deliveries as WebhookDeliveryRow[]).map((d) => (
              <div key={d.id} className="text-sm flex justify-between gap-4 py-2 border-b last:border-0">
                <span className="truncate">
                  <Badge variant={d.status === 'delivered' ? 'success' : d.status === 'failed' ? 'destructive' : 'secondary'} className="text-[10px] mr-2">{d.status}</Badge>
                  {d.event}
                </span>
                <span className="text-xs text-muted-foreground shrink-0">{new Date(d.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {isAdmin && (
        <Card>
          <CardHeader><CardTitle className="text-base">Audit log</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-64 overflow-y-auto">
            {(logs as AuditLogRow[]).length === 0 && <p className="text-sm text-muted-foreground">No audit entries yet</p>}
            {(logs as AuditLogRow[]).map((l) => (
              <div key={l.id} className="text-sm flex justify-between gap-4 py-2 border-b last:border-0">
                <span><span className="font-medium">{l.action}</span> {l.entity} {l.detail && `— ${l.detail}`}</span>
                <span className="text-xs text-muted-foreground shrink-0">{new Date(l.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </DashboardShell>
  );
}
