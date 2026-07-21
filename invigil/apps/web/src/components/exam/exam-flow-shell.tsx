'use client';

import { Logo } from '@/components/brand/logo';
import { cn } from '@/lib/utils';

type Step = { label: string; active?: boolean; done?: boolean };

export function ExamFlowShell({
  title,
  description,
  steps,
  children,
  className,
}: {
  title: string;
  description?: string;
  steps?: Step[];
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="exam-flow-bg flex flex-col min-h-screen">
      <header className="border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Logo size="sm" />
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Secure exam session
          </span>
        </div>
        {steps && steps.length > 0 && (
          <div className="border-t border-border/40 bg-background/50">
            <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-3 overflow-x-auto">
              {steps.map((step, i) => (
                <div key={step.label} className="flex items-center gap-2 shrink-0">
                  {i > 0 && <div className="h-px w-6 bg-border" />}
                  <div
                    className={cn(
                      'flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                      step.active && 'bg-primary text-primary-foreground shadow-sm',
                      step.done && !step.active && 'bg-success/10 text-success',
                      !step.active && !step.done && 'bg-muted text-muted-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                        step.active && 'bg-primary-foreground/20',
                        step.done && !step.active && 'bg-success/20',
                        !step.active && !step.done && 'bg-background',
                      )}
                    >
                      {step.done && !step.active ? '✓' : i + 1}
                    </span>
                    {step.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </header>

      <main className={cn('flex flex-1 items-center justify-center p-4 md:p-8', className)}>
        <div className="w-full max-w-lg animate-in fade-in slide-in-from-bottom-2 duration-500">
          {(title || description) && (
            <div className="mb-5 text-center md:text-left">
              <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
              {description && (
                <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">{description}</p>
              )}
            </div>
          )}
          <div className="surface-elevated rounded-2xl border border-border/60 bg-card overflow-hidden shadow-elevated">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
