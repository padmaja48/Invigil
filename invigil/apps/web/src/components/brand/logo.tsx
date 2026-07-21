import { cn } from '@/lib/utils';
import { Shield } from 'lucide-react';
import Link from 'next/link';

export function Logo({ className, showText = true, size = 'md' }: { className?: string; showText?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = { sm: 'h-7 w-7', md: 'h-8 w-8', lg: 'h-10 w-10' };
  const iconSizes = { sm: 'h-3.5 w-3.5', md: 'h-4 w-4', lg: 'h-5 w-5' };
  const textSizes = { sm: 'text-sm', md: 'text-base', lg: 'text-lg' };

  return (
    <Link href="/" className={cn('flex items-center gap-2.5 group', className)}>
      <div className={cn('rounded-lg bg-foreground flex items-center justify-center shrink-0 transition-transform group-hover:scale-105', sizes[size])}>
        <Shield className={cn('text-background', iconSizes[size])} strokeWidth={2.25} />
      </div>
      {showText && (
        <div className="min-w-0">
          <span className={cn('font-semibold tracking-tight block leading-none', textSizes[size])}>Invigil</span>
          {size !== 'sm' && <span className="text-[10px] text-muted-foreground font-medium tracking-wide uppercase">Proctoring</span>}
        </div>
      )}
    </Link>
  );
}
