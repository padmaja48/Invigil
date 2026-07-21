'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, Users } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, OrganizationDetail } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function OrganizationsPage() {
  const { token, user } = useAuth();
  const qc = useQueryClient();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', slug: '', primaryColor: '#0E9F8E' });
  const [branding, setBranding] = useState({ primaryColor: '', name: '' });

  const { data: current } = useQuery({
    queryKey: ['organization'],
    queryFn: () => api.organization(token!),
    enabled: !!token,
  });

  const { data: all = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => api.organizations(token!),
    enabled: !!token && isSuperAdmin,
  });

  const createMut = useMutation({
    mutationFn: () => api.createOrganization(token!, form),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['organizations'] }); setOpen(false); },
  });

  const brandMut = useMutation({
    mutationFn: () => api.updateOrgBranding(token!, {
      primaryColor: branding.primaryColor || undefined,
      name: branding.name || undefined,
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['organization'] }),
  });

  const org = current as OrganizationDetail | undefined;

  return (
    <DashboardShell>
      <PageHeader
        title="Organizations"
        description="Multi-tenant management and white-label branding"
        breadcrumbs={[{ label: 'Organizations' }]}
        actions={
          isSuperAdmin ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4 mr-1.5" /> New organization
            </Button>
          ) : undefined
        }
      />

      {org && (
        <Card className="mb-6">
          <CardContent className="p-6">
            <div className="flex items-start gap-4">
              <div className="h-12 w-12 rounded-xl flex items-center justify-center text-white font-bold" style={{ backgroundColor: org.primaryColor }}>
                {org.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-lg">{org.name}</h3>
                <p className="text-sm text-muted-foreground">{org.slug} · {org.licenseTier}</p>
                <div className="flex gap-4 mt-3 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {org._count?.users ?? 0} users</span>
                  <span>{org._count?.assessments ?? 0} assessments</span>
                  <span>{org._count?.departments ?? 0} departments</span>
                </div>
              </div>
              <Badge variant="secondary">Current org</Badge>
            </div>

            {isSuperAdmin && (
              <div className="mt-6 pt-6 border-t grid md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label>Display name</Label>
                  <Input value={branding.name || org.name} onChange={(e) => setBranding({ ...branding, name: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Brand color</Label>
                  <Input type="color" value={branding.primaryColor || org.primaryColor} onChange={(e) => setBranding({ ...branding, primaryColor: e.target.value })} className="h-10" />
                </div>
                <div className="flex items-end">
                  <Button onClick={() => brandMut.mutate()} disabled={brandMut.isPending}>Save branding</Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {isSuperAdmin && (
        <div className="grid gap-4 md:grid-cols-2">
          {(all as OrganizationDetail[]).map((o) => (
            <Card key={o.id}>
              <CardContent className="p-5 flex items-center gap-4">
                <Building2 className="h-8 w-8 text-muted-foreground" />
                <div>
                  <p className="font-medium">{o.name}</p>
                  <p className="text-xs text-muted-foreground">{o._count?.users ?? 0} users · {o._count?.assessments ?? 0} assessments</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <Card className="w-full max-w-md">
            <CardContent className="p-6 space-y-4">
              <h3 className="font-semibold">Create organization</h3>
              <div className="space-y-1.5"><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Slug</Label><Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="acme-corp" /></div>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => createMut.mutate()} disabled={!form.name || !form.slug}>Create</Button>
                <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
