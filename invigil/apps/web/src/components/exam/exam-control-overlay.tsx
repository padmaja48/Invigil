'use client';

import { AlertTriangle, Ban, PauseCircle, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ExamControlNotice =
  | { kind: 'warn'; warningsRemaining: number; warningsUsed: number }
  | { kind: 'broadcast' }
  | { kind: 'pause' }
  | { kind: 'resume' }
  | { kind: 'disqualify' }
  | { kind: 'auto_submit'; reason: string };

type Props = {
  notice: ExamControlNotice | null;
  paused: boolean;
  disqualified: boolean;
  onDismissNotice: () => void;
  onPauseInteraction: () => void;
};

export function ExamControlOverlay({ notice, paused, disqualified, onDismissNotice, onPauseInteraction }: Props) {
  if (disqualified) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4">
        <div className="max-w-md w-full rounded-2xl border border-destructive/40 bg-card p-8 text-center shadow-elevated-lg">
          <Ban className="mx-auto h-12 w-12 text-destructive mb-4" />
          <h2 className="text-xl font-bold text-destructive mb-2">Disqualified</h2>
          <p className="text-sm text-muted-foreground">
            You are disqualified from this exam. You cannot continue or submit answers.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      {paused && (
        <div
          className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-[2px]"
          onClick={onPauseInteraction}
          onKeyDown={(e) => e.key === 'Enter' && onPauseInteraction()}
          role="button"
          tabIndex={0}
          aria-label="Exam paused overlay"
        />
      )}

      {notice && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4">
          <div
            className={cn(
              'max-w-md w-full rounded-2xl border bg-card p-6 shadow-elevated-lg animate-in zoom-in-95 duration-200',
              notice.kind === 'broadcast' && 'border-destructive/50',
              notice.kind === 'warn' && 'border-warning/50',
              notice.kind === 'pause' && 'border-warning/50',
              notice.kind === 'resume' && 'border-success/50',
              notice.kind === 'auto_submit' && 'border-destructive/50',
            )}
          >
            {notice.kind === 'warn' && (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-warning/15">
                    <AlertTriangle className="h-6 w-6 text-warning" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold">Invigilator warning</h2>
                    <p className="text-sm text-muted-foreground">
                      {notice.warningsUsed} of 3 warnings used
                    </p>
                  </div>
                </div>
                <p className="text-sm mb-2">
                  You have received a warning from the invigilator. Please follow exam rules.
                </p>
                <p className="text-2xl font-bold text-warning tabular-nums mb-6 text-center">
                  {notice.warningsRemaining} warning{notice.warningsRemaining === 1 ? '' : 's'} remaining
                </p>
                {notice.warningsRemaining === 0 && (
                  <p className="text-sm text-destructive mb-4 text-center font-medium">
                    Your exam will be submitted automatically.
                  </p>
                )}
              </>
            )}

            {notice.kind === 'broadcast' && (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/15">
                    <ShieldAlert className="h-6 w-6 text-destructive" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-destructive">Severe warning</h2>
                    <p className="text-sm text-muted-foreground">Broadcast from invigilator</p>
                  </div>
                </div>
                <p className="text-sm mb-6">
                  A severe warning has been issued. Any further broadcast warning will automatically submit your exam.
                </p>
              </>
            )}

            {notice.kind === 'pause' && (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-warning/15">
                    <PauseCircle className="h-6 w-6 text-warning" />
                  </div>
                  <h2 className="text-lg font-bold">Exam paused</h2>
                </div>
                <p className="text-sm mb-6">
                  The invigilator paused your exam because you did something suspicious. Please wait until you are resumed.
                </p>
              </>
            )}

            {notice.kind === 'resume' && (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/15">
                    <CheckCircle2 className="h-6 w-6 text-success" />
                  </div>
                  <h2 className="text-lg font-bold text-success">Exam resumed</h2>
                </div>
                <p className="text-sm mb-6">You can continue your exam.</p>
              </>
            )}

            {notice.kind === 'auto_submit' && (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <ShieldAlert className="h-10 w-10 text-destructive" />
                  <h2 className="text-lg font-bold text-destructive">Exam submitted</h2>
                </div>
                <p className="text-sm mb-6">{notice.reason}</p>
              </>
            )}

            {notice.kind !== 'auto_submit' && (
              <Button className="w-full" onClick={onDismissNotice}>
                {notice.kind === 'pause' ? 'I understand' : 'Continue'}
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
