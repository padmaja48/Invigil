'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, IdentityVerification } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export default function IdentityReviewPage() {
  const { token } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState<ReviewStatus>('PENDING');

  const { data = [], isLoading, refetch } = useQuery({
    queryKey: ['identity-verifications', status],
    queryFn: () => api.identityVerifications(token!, status),
    enabled: !!token,
  });

  const reviewMut = useMutation({
    mutationFn: ({ id, nextStatus, rejectionReason }: { id: string; nextStatus: 'APPROVED' | 'REJECTED'; rejectionReason?: string }) =>
      api.reviewIdentityVerification(token!, id, { status: nextStatus, rejectionReason }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['identity-verifications'] }),
  });

  const rows = data as IdentityVerification[];

  function reject(id: string) {
    const rejectionReason = window.prompt('Reason for rejection');
    if (rejectionReason === null) return;
    reviewMut.mutate({ id, nextStatus: 'REJECTED', rejectionReason });
  }

  return (
    <DashboardShell>
      <PageHeader
        title="Identity Review"
        description="Approve or reject pending candidate identity checks"
        breadcrumbs={[{ label: 'Identity Review' }]}
        actions={
          <div className="flex items-center gap-2">
            <select
              className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              value={status}
              onChange={(e) => setStatus(e.target.value as ReviewStatus)}
            >
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </select>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="mr-1.5 h-4 w-4" /> Refresh
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <Card><CardContent className="py-16 text-center text-muted-foreground">Loading identity checks</CardContent></Card>
      ) : rows.length === 0 ? (
        <Card><CardContent className="py-16 text-center text-muted-foreground">No identity checks found</CardContent></Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {rows.map((row) => (
            <Card key={row.id} className="overflow-hidden">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{row.user?.name || 'Candidate'}</CardTitle>
                    <p className="truncate text-xs text-muted-foreground">{row.user?.email}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {row.session?.assessment?.title || row.session?.title || 'Assessment session'}
                    </p>
                  </div>
                  <Badge variant={row.status === 'APPROVED' ? 'success' : row.status === 'REJECTED' ? 'destructive' : 'warning'}>
                    {row.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                      <ShieldCheck className="h-3.5 w-3.5" /> Selfie
                    </div>
                    {row.images?.selfie ? (
                      <div className="relative aspect-video w-full overflow-hidden rounded-lg border">
                        <Image src={row.images.selfie} alt="Candidate selfie" fill unoptimized className="object-cover" />
                      </div>
                    ) : (
                      <div className="aspect-video rounded-lg border bg-muted" />
                    )}
                  </div>
                  <div>
                    <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                      <ShieldCheck className="h-3.5 w-3.5" /> ID document
                    </div>
                    {row.images?.idDocument ? (
                      <div className="relative aspect-video w-full overflow-hidden rounded-lg border">
                        <Image src={row.images.idDocument} alt="Candidate ID document" fill unoptimized className="object-cover" />
                      </div>
                    ) : (
                      <div className="aspect-video rounded-lg border bg-muted" />
                    )}
                  </div>
                </div>

                {row.rejectionReason && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{row.rejectionReason}</p>}

                {row.status === 'PENDING' && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => reviewMut.mutate({ id: row.id, nextStatus: 'APPROVED' })} disabled={reviewMut.isPending}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Approve
                    </Button>
                    <Button variant="destructive" size="sm" onClick={() => reject(row.id)} disabled={reviewMut.isPending}>
                      <XCircle className="mr-1.5 h-4 w-4" /> Reject
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}
