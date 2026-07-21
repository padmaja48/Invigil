'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, Shield, Eye, Code2, BarChart3, CheckCircle2, Users, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Logo } from '@/components/brand/logo';
import { cn } from '@/lib/utils';

const TRUSTED = ['Acme Corp', 'State University', 'TechHire', 'GovCert', 'FinServe'];

const STATS = [
  { value: '10,000+', label: 'Concurrent candidates' },
  { value: '99.9%', label: 'Platform uptime' },
  { value: '<300ms', label: 'Autosave latency' },
  { value: '15+', label: 'Question types' },
];

const FEATURES = [
  {
    icon: Eye,
    title: 'AI Proctoring',
    desc: 'Face detection, gaze tracking, audio anomalies, and object detection with explainable integrity scores.',
  },
  {
    icon: Shield,
    title: 'Browser Lockdown',
    desc: 'Fullscreen enforcement, tab-switch detection, clipboard blocking, and multi-monitor awareness.',
  },
  {
    icon: Code2,
    title: 'Coding & SQL Tests',
    desc: 'Sandboxed execution across 12+ languages with hidden test cases and plagiarism signals.',
  },
  {
    icon: BarChart3,
    title: 'Hiring Analytics',
    desc: 'Pass rates, skill breakdowns, cheating statistics, and recruiter dashboards — built for assessments.',
  },
];

function DashboardPreview() {
  return (
    <div className="surface-elevated overflow-hidden rounded-2xl border border-border/60">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-border/60 bg-background-secondary/50">
        <div className="flex gap-1.5">
          <div className="h-2.5 w-2.5 rounded-full bg-border" />
          <div className="h-2.5 w-2.5 rounded-full bg-border" />
          <div className="h-2.5 w-2.5 rounded-full bg-border" />
        </div>
        <div className="flex-1 h-6 rounded-md bg-muted/60 max-w-[200px] mx-auto" />
      </div>
      <div className="flex">
        <div className="w-44 border-r border-border/60 bg-sidebar p-3 space-y-2 hidden sm:block">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className={cn('h-7 rounded-md', i === 1 ? 'bg-foreground/10' : 'bg-muted/40')} />
          ))}
        </div>
        <div className="flex-1 p-4 space-y-4">
          <div className="grid grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 rounded-lg border border-border/60 bg-background p-3">
                <div className="h-2 w-12 bg-muted rounded mb-2" />
                <div className="h-4 w-8 bg-foreground/10 rounded" />
              </div>
            ))}
          </div>
          <div className="h-32 rounded-lg border border-border/60 bg-muted/20 flex items-end gap-2 p-4">
            {[40, 65, 45, 80, 55, 70, 90, 60].map((h, i) => (
              <div key={i} className="flex-1 bg-primary/20 rounded-t-sm" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-6 h-[60px] flex items-center justify-between">
          <Logo />
          <nav className="hidden md:flex items-center gap-6 text-[13px] text-muted-foreground">
            <a href="#features" className="hover:text-foreground transition-colors">Features</a>
            <a href="#platform" className="hover:text-foreground transition-colors">Platform</a>
            <a href="#security" className="hover:text-foreground transition-colors">Security</a>
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/login"><Button variant="ghost" size="sm" className="text-[13px] h-9">Sign in</Button></Link>
            <Link href="/login"><Button size="sm" className="text-[13px] h-9">Request demo</Button></Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-border/60">
        <div className="absolute inset-0 grid-bg opacity-40" />
        <div className="absolute inset-0 bg-gradient-to-b from-background via-background/80 to-background" />
        <div className="relative max-w-6xl mx-auto px-6 pt-20 pb-16 md:pt-28 md:pb-24">
          <div className="max-w-2xl">
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
              <div className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-background-secondary px-3 py-1 text-[12px] font-medium text-muted-foreground mb-6">
                <Zap className="h-3 w-3 text-primary" />
                Enterprise assessment platform
              </div>
              <h1 className="text-[40px] md:text-[56px] font-semibold tracking-tight leading-[1.08] text-balance">
                High-stakes exams,<br />
                <span className="text-muted-foreground">zero compromise.</span>
              </h1>
              <p className="mt-5 text-[16px] md:text-[17px] text-muted-foreground leading-relaxed max-w-lg">
                Invigil delivers AI-proctored online assessments for hiring, certification, and government exams — with live invigilation at enterprise scale.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href="/login">
                  <Button className="h-10 px-5 text-[13px] font-medium">
                    Start free demo <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                  </Button>
                </Link>
                <Link href="/login">
                  <Button variant="outline" className="h-10 px-5 text-[13px] font-medium border-border/80">
                    View live proctoring
                  </Button>
                </Link>
              </div>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.15 }}
            className="mt-16"
            id="platform"
          >
            <DashboardPreview />
          </motion.div>
        </div>
      </section>

      {/* Stats */}
      <section className="border-b border-border/60 bg-background-secondary/30">
        <div className="max-w-6xl mx-auto px-6 py-12 grid grid-cols-2 md:grid-cols-4 gap-8">
          {STATS.map((s) => (
            <div key={s.label}>
              <p className="text-[24px] md:text-[28px] font-semibold tracking-tight tabular-nums">{s.value}</p>
              <p className="text-[13px] text-muted-foreground mt-1">{s.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Trusted by */}
      <section className="border-b border-border/60">
        <div className="max-w-6xl mx-auto px-6 py-10">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground text-center mb-6">Trusted by assessment teams</p>
          <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-4">
            {TRUSTED.map((name) => (
              <span key={name} className="text-[14px] font-medium text-muted-foreground/60">{name}</span>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="max-w-6xl mx-auto px-6 py-20 md:py-28">
        <div className="max-w-lg mb-12">
          <h2 className="text-[28px] md:text-[32px] font-semibold tracking-tight">Built for assessment integrity</h2>
          <p className="mt-3 text-[15px] text-muted-foreground leading-relaxed">
            Not an LMS. Every feature is designed for secure, scalable, high-stakes examinations.
          </p>
        </div>
        <div className="grid md:grid-cols-2 gap-5">
          {FEATURES.map((f, i) => (
            <motion.div
              key={f.title}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.05 }}
              className="surface p-6 hover:border-border transition-colors"
            >
              <div className="h-9 w-9 rounded-lg border border-border/80 bg-background-secondary flex items-center justify-center mb-4">
                <f.icon className="h-4 w-4 text-foreground" strokeWidth={2} />
              </div>
              <h3 className="text-[15px] font-semibold mb-2">{f.title}</h3>
              <p className="text-[13px] text-muted-foreground leading-relaxed">{f.desc}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Security */}
      <section id="security" className="border-t border-border/60 bg-background-secondary/30">
        <div className="max-w-6xl mx-auto px-6 py-20">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className="text-[28px] font-semibold tracking-tight">Enterprise security by default</h2>
              <p className="mt-3 text-[15px] text-muted-foreground leading-relaxed">
                RBAC across six roles, audit logs, session policies, IP restrictions, and immutable proctoring evidence archives.
              </p>
              <ul className="mt-6 space-y-3">
                {['Multi-tenant organization isolation', 'JWT + refresh token authentication', 'WCAG AA accessibility', 'Docker & Kubernetes ready'].map((item) => (
                  <li key={item} className="flex items-center gap-2.5 text-[13px]">
                    <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="surface p-6 space-y-4">
              {[
                { label: 'Active sessions', val: '24', icon: Users },
                { label: 'Integrity score avg', val: '94.2%', icon: Shield },
                { label: 'AI alerts today', val: '7', icon: Eye },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between py-3 border-b border-border/60 last:border-0">
                  <div className="flex items-center gap-3">
                    <row.icon className="h-4 w-4 text-muted-foreground" />
                    <span className="text-[13px] text-muted-foreground">{row.label}</span>
                  </div>
                  <span className="text-[15px] font-semibold tabular-nums">{row.val}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="border-t border-border/60">
        <div className="max-w-6xl mx-auto px-6 py-20 text-center">
          <h2 className="text-[28px] font-semibold tracking-tight">Ready to run your first proctored exam?</h2>
          <p className="mt-3 text-[15px] text-muted-foreground">Launch the demo in under 2 minutes. No credit card required.</p>
          <Link href="/login" className="inline-block mt-8">
            <Button size="lg" className="h-11 px-6 text-[14px]">Get started <ArrowRight className="h-4 w-4 ml-2" /></Button>
          </Link>
        </div>
      </section>

      <footer className="border-t border-border/60 py-8">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-[12px] text-muted-foreground">
          <Logo size="sm" />
          <p>© 2026 Invigil. Enterprise Online Assessment & AI Proctoring.</p>
        </div>
      </footer>
    </div>
  );
}
