import {
  LayoutDashboard,
  ClipboardList,
  Library,
  Users,
  Shield,
  ShieldCheck,
  Code2,
  Database,
  FileBarChart,
  BarChart3,
  Award,
  Bell,
  Building2,
  Settings,
  type LucideIcon,
} from 'lucide-react';

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  roles?: readonly string[];
  badge?: string;
};

export type NavSection = {
  title: string;
  items: NavItem[];
};

const ALL_ITEMS = {
  dashboard: { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  assessments: { href: '/dashboard/assessments', label: 'Assessments', icon: ClipboardList, roles: ['SUPER_ADMIN', 'TRAINER'] },
  questionBank: { href: '/dashboard/question-bank', label: 'Question Bank', icon: Library, roles: ['SUPER_ADMIN', 'TRAINER'] },
  candidates: { href: '/dashboard/candidates', label: 'Candidates', icon: Users, roles: ['SUPER_ADMIN', 'TRAINER'] },
  invigilation: { href: '/dashboard/invigilator', label: 'Live Monitor', icon: Shield, roles: ['SUPER_ADMIN', 'TRAINER', 'INVIGILATOR', 'OBSERVER'], badge: 'Live' },
  identity: { href: '/dashboard/identity', label: 'Identity Review', icon: ShieldCheck, roles: ['SUPER_ADMIN', 'INVIGILATOR'] },
  coding: { href: '/dashboard/coding', label: 'Coding Tests', icon: Code2, roles: ['SUPER_ADMIN', 'TRAINER'] },
  sql: { href: '/dashboard/sql', label: 'SQL Tests', icon: Database, roles: ['SUPER_ADMIN', 'TRAINER'] },
  reports: { href: '/dashboard/reports', label: 'Reports', icon: FileBarChart, roles: ['SUPER_ADMIN', 'TRAINER', 'EVALUATOR'] },
  analytics: { href: '/dashboard/analytics', label: 'Analytics', icon: BarChart3, roles: ['SUPER_ADMIN', 'TRAINER'] },
  certificates: { href: '/dashboard/certificates', label: 'Certificates', icon: Award, roles: ['SUPER_ADMIN', 'TRAINER'] },
  notifications: { href: '/dashboard/notifications', label: 'Notifications', icon: Bell },
  organizations: { href: '/dashboard/organizations', label: 'Organizations', icon: Building2, roles: ['SUPER_ADMIN'] },
  settings: { href: '/dashboard/settings', label: 'Settings', icon: Settings },
} satisfies Record<string, NavItem>;

function filterByRole(items: readonly NavItem[] | NavItem[], role: string): NavItem[] {
  return items.filter((i) => !i.roles || i.roles.includes(role)) as NavItem[];
}

export function getNavSections(role: string): NavSection[] {
  if (role === 'CANDIDATE') {
    return [{
      title: 'Exams',
      items: [
        { href: '/dashboard/candidate', label: 'My Assessments', icon: ClipboardList },
        { href: '/dashboard/candidate/results', label: 'Results', icon: BarChart3 },
      ],
    }];
  }
  if (role === 'EVALUATOR') {
    return [{
      title: 'Grading',
      items: [
        { href: '/dashboard/evaluator', label: 'Grading Queue', icon: ClipboardList },
        { href: '/dashboard/reports', label: 'Reports', icon: FileBarChart },
      ],
    }];
  }

  return [
    { title: 'Overview', items: filterByRole([ALL_ITEMS.dashboard], role) },
    {
      title: 'Assessments',
      items: filterByRole([ALL_ITEMS.assessments, ALL_ITEMS.questionBank, ALL_ITEMS.coding, ALL_ITEMS.sql], role),
    },
    {
      title: 'Operations',
      items: filterByRole([ALL_ITEMS.candidates, ALL_ITEMS.invigilation, ALL_ITEMS.identity], role),
    },
    {
      title: 'Insights',
      items: filterByRole([ALL_ITEMS.reports, ALL_ITEMS.analytics], role),
    },
    {
      title: 'Administration',
      items: filterByRole([ALL_ITEMS.certificates, ALL_ITEMS.notifications, ALL_ITEMS.organizations, ALL_ITEMS.settings], role),
    },
  ].filter((s) => s.items.length > 0);
}

export function getNavForRole(role: string): NavItem[] {
  return getNavSections(role).flatMap((s) => s.items);
}

export function dashboardPath(role: string): string {
  const map: Record<string, string> = {
    SUPER_ADMIN: '/dashboard',
    TRAINER: '/dashboard',
    INVIGILATOR: '/dashboard/invigilator',
    EVALUATOR: '/dashboard/evaluator',
    OBSERVER: '/dashboard/invigilator',
    CANDIDATE: '/dashboard/candidate',
  };
  return map[role] || '/dashboard/candidate';
}
