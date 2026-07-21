'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Copy, Download, ExternalLink, QrCode } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, CertificateRow, IssuedCertificate } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/dashboard/empty-state';

export default function CertificatesPage() {
  const { token } = useAuth();
  const qc = useQueryClient();
  const [issued, setIssued] = useState<IssuedCertificate | null>(null);

  const { data: certs = [], isLoading } = useQuery({
    queryKey: ['certificates'],
    queryFn: () => api.certificates(token!),
    enabled: !!token,
  });

  const issueMut = useMutation({
    mutationFn: (resultId: string) => api.issueCertificate(token!, resultId),
    onSuccess: (data) => { setIssued(data); qc.invalidateQueries({ queryKey: ['certificates'] }); },
  });

  const rows = certs as CertificateRow[];

  function verifyUrl(code: string) {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/certificates/verify/${code}`;
  }

  function downloadUrl(code: string) {
    return `/api/v1/certificates/${code}/download`;
  }

  return (
    <DashboardShell>
      <PageHeader
        title="Certificates"
        description="Issue and verify digital certificates with QR codes"
        breadcrumbs={[{ label: 'Certificates' }]}
      />

      {isLoading && <div className="h-32 rounded-xl border animate-pulse bg-card" />}

      {!isLoading && rows.length === 0 && (
        <Card>
          <EmptyState icon={Award} title="No certificates yet" description="Certificates are auto-issued when results are published. Issue manually from published results below." />
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((c) => (
          <Card key={c.id} className="hover:shadow-elevated transition-shadow">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-semibold">{c.attempt.candidate.name}</h3>
                  <p className="text-sm text-muted-foreground">{c.attempt.session.assessment.title}</p>
                </div>
                <Badge variant={c.certificateUrl ? 'success' : 'warning'}>
                  {c.certificateUrl ? 'Issued' : 'Pending issue'}
                </Badge>
              </div>
              <div className="flex gap-4 text-sm">
                <span>Score: {c.totalScore}/{c.maxScore}</span>
                {c.publishedAt && <span className="text-muted-foreground">{new Date(c.publishedAt).toLocaleDateString()}</span>}
              </div>
              <div className="flex gap-2">
                {!c.certificateUrl ? (
                  <Button size="sm" onClick={() => issueMut.mutate(c.id)} disabled={issueMut.isPending}>
                    <Award className="h-4 w-4 mr-1.5" /> Issue certificate
                  </Button>
                ) : (
                  <>
                    <Button size="sm" variant="outline" asChild>
                      <a href={verifyUrl(c.certificateUrl)} target="_blank" rel="noreferrer">
                        <ExternalLink className="h-4 w-4 mr-1.5" /> Verify
                      </a>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <a href={downloadUrl(c.certificateUrl)}>
                        <Download className="h-4 w-4 mr-1.5" /> PDF
                      </a>
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(verifyUrl(c.certificateUrl!))}>
                      <Copy className="h-4 w-4 mr-1.5" /> Copy link
                    </Button>
                  </>
                )}
              </div>
              {c.certificateUrl && (
                <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border">
                  <QrCode className="h-10 w-10 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Verification code</p>
                    <p className="font-mono text-sm truncate">{c.certificateUrl}</p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {issued && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <Card className="w-full max-w-md">
            <CardContent className="p-6 space-y-4 text-center">
              <Award className="h-12 w-12 mx-auto text-primary" />
              <h3 className="font-semibold text-lg">Certificate issued</h3>
              <p className="text-sm text-muted-foreground">{issued.candidate} — {issued.assessment}</p>
              <p className="font-mono text-sm bg-muted p-3 rounded-lg">{issued.verificationCode}</p>
              {issued.certificateDownloadUrl && (
                <Button variant="outline" className="w-full" asChild>
                  <a href={`/api${issued.certificateDownloadUrl}`}>
                    <Download className="h-4 w-4 mr-1.5" /> Download PDF
                  </a>
                </Button>
              )}
              <Button className="w-full" onClick={() => setIssued(null)}>Done</Button>
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
