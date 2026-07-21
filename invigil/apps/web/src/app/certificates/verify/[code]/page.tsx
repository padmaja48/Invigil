'use client';

import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Award, CheckCircle2, Download, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';

export default function VerifyCertificatePage() {
  const { code } = useParams<{ code: string }>();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['verify-cert', code],
    queryFn: () => api.verifyCertificate(code),
    enabled: !!code,
    retry: false,
  });

  return (
    <div className="min-h-screen bg-background-secondary flex flex-col items-center justify-center p-6">
      <div className="mb-8"><Logo /></div>

      {isLoading && <div className="h-48 w-full max-w-md rounded-xl border animate-pulse bg-card" />}

      {isError && (
        <Card className="w-full max-w-md">
          <CardContent className="p-8 text-center">
            <XCircle className="h-12 w-12 mx-auto text-destructive mb-4" />
            <h1 className="text-xl font-semibold">Invalid certificate</h1>
            <p className="text-sm text-muted-foreground mt-2">This verification code was not found or has expired.</p>
          </CardContent>
        </Card>
      )}

      {data?.valid && (
        <Card className="w-full max-w-md border-success/30">
          <CardContent className="p-8">
            <div className="text-center mb-6">
              <CheckCircle2 className="h-12 w-12 mx-auto text-success mb-3" />
              <Badge variant="success">Verified</Badge>
              <h1 className="text-xl font-semibold mt-3">Certificate of Completion</h1>
              <p className="text-sm text-muted-foreground">{data.organization}</p>
            </div>
            <div className="space-y-3 text-sm border-t pt-6">
              <div className="flex justify-between"><span className="text-muted-foreground">Candidate</span><span className="font-medium">{data.candidate}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Assessment</span><span className="font-medium">{data.assessment}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Score</span><span className="font-medium">{data.score}/{data.maxScore}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Integrity</span><span className="font-medium">{Math.round(data.integrityScore)}%</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Issued</span><span>{data.issuedAt ? new Date(data.issuedAt).toLocaleDateString() : '—'}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Code</span><span className="font-mono text-xs">{data.verificationCode}</span></div>
            </div>
            <div className="mt-6 flex justify-center">
              <Award className="h-16 w-16 text-primary/30" />
            </div>
            {data.certificateDownloadUrl && (
              <Button className="mt-6 w-full" variant="outline" asChild>
                <a href={`/api${data.certificateDownloadUrl}`}>
                  <Download className="h-4 w-4 mr-1.5" /> Download PDF
                </a>
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
