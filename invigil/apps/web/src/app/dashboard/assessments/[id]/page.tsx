'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Code2,
  Mail,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import {
  api,
  AssessmentDetail,
  AssessmentInput,
  AssessmentSection,
  CandidateUser,
  CreateQuestionInput,
  LockdownRules,
  QuestionBankItem,
  SessionRow,
} from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type TabId = 'basics' | 'questions' | 'syllabus' | 'schedule' | 'proctoring';

const tabs: { id: TabId; label: string; icon: typeof SlidersHorizontal }[] = [
  { id: 'basics', label: 'Basics', icon: SlidersHorizontal },
  { id: 'questions', label: 'Questions', icon: Code2 },
  { id: 'syllabus', label: 'Syllabus', icon: BookOpen },
  { id: 'schedule', label: 'Schedule & batches', icon: CalendarDays },
  { id: 'proctoring', label: 'Proctoring', icon: ShieldCheck },
];

const selectClass =
  'h-11 w-full rounded-lg border border-border/80 bg-background px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring/50';
const textareaClass =
  'w-full rounded-lg border border-border/80 bg-background px-3 py-2 text-[13px] transition-colors placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring/50';

function defaultStartsAt() {
  return new Date(Date.now() + 3600000).toISOString().slice(0, 16);
}

function defaultEndsAt() {
  return new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 16);
}

function toDateTimeLocal(value?: string) {
  if (!value) return '';
  return new Date(value).toISOString().slice(0, 16);
}

function parseInviteCandidates(text: string) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, email] = line.includes(',') ? line.split(',').map((part) => part.trim()) : ['', line];
      return { name: name || undefined, email: email || line };
    });
}

function readableType(type: string) {
  return type.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function testCount(item: QuestionBankItem) {
  if (Array.isArray(item.testCases)) return item.testCases.length;
  if (item.testCases && typeof item.testCases === 'object' && 'cases' in item.testCases) {
    const cases = (item.testCases as { cases?: unknown }).cases;
    return Array.isArray(cases) ? cases.length : 0;
  }
  return item.type === 'CODING' || item.type === 'SQL' ? 1 : 0;
}

export default function AssessmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { token } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabId>('basics');
  const [bankSectionId, setBankSectionId] = useState('');
  const [selectedBankIds, setSelectedBankIds] = useState<string[]>([]);
  const [questionOpen, setQuestionOpen] = useState(false);
  const [sectionOpen, setSectionOpen] = useState(false);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [invitingSessionId, setInvitingSessionId] = useState<string | null>(null);
  const [inviteText, setInviteText] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [initializedFromQuery, setInitializedFromQuery] = useState(false);
  const [basicsForm, setBasicsForm] = useState({
    title: '',
    language: 'en',
    durationMins: '90',
    published: false,
    passingScore: '60',
    maxAttempts: '1',
    description: '',
  });
  const [proctorForm, setProctorForm] = useState({
    proctoringLevel: 'high',
    requireIdentity: true,
    requireEnvironmentScan: true,
    lockdownBrowser: true,
    calculator: false,
    openBook: false,
    preventTabSwitch: true,
    copyPasteBlocked: true,
    fullScreen: true,
    breaksAllowed: false,
    shuffleQuestions: true,
    shuffleOptions: true,
    practiceMode: false,
    negativeMarking: '0',
  });
  const [scheduleForm, setScheduleForm] = useState({
    sessionId: '',
    title: 'Primary exam window',
    startsAt: defaultStartsAt(),
    endsAt: defaultEndsAt(),
    capacity: '100',
    selectedBatchIds: [] as string[],
  });
  const [sectionForm, setSectionForm] = useState({ title: '', durationMins: '', instructions: '' });
  const [questionForm, setQuestionForm] = useState({
    type: 'MCQ',
    prompt: '',
    sectionId: '',
    difficulty: 'EASY',
    skill: 'General',
    topic: '',
    tags: '',
    options: 'Option A\nOption B\nOption C\nOption D',
    correctAnswer: '0',
    points: '1',
    codeTemplate: 'function solution(input) {\n  return input;\n}',
    testCases: '[\n  { "input": "hello", "expected": "hello", "public": true }\n]',
    sqlSchema: 'CREATE TABLE users (id INT, name TEXT);',
    sqlExpected: 'select * from users',
  });

  useEffect(() => {
    if (initializedFromQuery) return;
    const tab = searchParams.get('tab') as TabId | null;
    const questionType = searchParams.get('questionType');
    const skill = searchParams.get('skill');
    if (tab && tabs.some((item) => item.id === tab)) setActiveTab(tab);
    if (questionType) {
      setQuestionForm((current) => ({
        ...current,
        type: questionType,
        skill: skill || current.skill,
        correctAnswer: questionType === 'TRUE_FALSE' ? 'true' : '0',
      }));
    } else if (skill) {
      setQuestionForm((current) => ({ ...current, skill }));
    }
    if (searchParams.get('openQuestion') === '1') setQuestionOpen(true);
    setInitializedFromQuery(true);
  }, [initializedFromQuery, searchParams]);

  const { data: assessment, isLoading } = useQuery({
    queryKey: ['assessment', id],
    queryFn: () => api.assessment(token!, id),
    enabled: !!token && !!id,
  });

  const { data: bank = [] } = useQuery({
    queryKey: ['question-bank'],
    queryFn: () => api.questionBank(token!),
    enabled: !!token,
  });

  const { data: batches = [] } = useQuery({
    queryKey: ['batches'],
    queryFn: () => api.batches(token!),
    enabled: !!token,
  });

  const { data: candidates = [] } = useQuery({
    queryKey: ['candidates'],
    queryFn: () => api.users(token!, 'CANDIDATE'),
    enabled: !!token,
  });

  useEffect(() => {
    if (!assessment) return;
    const rules = (assessment.lockdownRules ?? {}) as LockdownRules;
    setBasicsForm({
      title: assessment.title || '',
      language: assessment.languages?.[0] || 'en',
      durationMins: String(assessment.durationMins || 90),
      published: Boolean(assessment.published),
      passingScore: String(assessment.passingScore ?? 60),
      maxAttempts: String(assessment.maxAttempts ?? 1),
      description: assessment.description || '',
    });
    setProctorForm({
      proctoringLevel: assessment.proctoringLevel || 'high',
      requireIdentity: rules.requireIdentity ?? true,
      requireEnvironmentScan: rules.requireEnvironmentScan ?? true,
      lockdownBrowser: rules.lockdownBrowser ?? true,
      calculator: rules.calculator ?? false,
      openBook: rules.openBook ?? false,
      preventTabSwitch: rules.preventTabSwitch ?? true,
      copyPasteBlocked: rules.copyPasteBlocked ?? true,
      fullScreen: rules.fullScreen ?? true,
      breaksAllowed: rules.breaksAllowed ?? false,
      shuffleQuestions: assessment.shuffleQuestions ?? true,
      shuffleOptions: assessment.shuffleOptions ?? true,
      practiceMode: assessment.practiceMode ?? false,
      negativeMarking: String(assessment.negativeMarking ?? 0),
    });
    const firstSession = assessment.sessions?.[0];
    setScheduleForm((current) => ({
      ...current,
      sessionId: firstSession?.id || '',
      title: firstSession?.title || `${assessment.title || 'Exam'} window`,
      startsAt: toDateTimeLocal(firstSession?.startsAt) || current.startsAt,
      endsAt: toDateTimeLocal(firstSession?.endsAt) || current.endsAt,
      capacity: String(firstSession?.capacity || current.capacity || 100),
    }));
  }, [assessment]);

  const a = assessment as AssessmentDetail | undefined;
  const sections = useMemo(
    () => [...(a?.sections ?? [])].sort((left, right) => left.orderIndex - right.orderIndex),
    [a?.sections],
  );
  const sectionById = useMemo(() => new Map(sections.map((section) => [section.id, section])), [sections]);
  const selectedCandidates = useMemo(
    () =>
      (candidates as CandidateUser[]).filter((candidate) =>
        scheduleForm.selectedBatchIds.includes(candidate.batchId || ''),
      ),
    [candidates, scheduleForm.selectedBatchIds],
  );

  const saveAssessmentMut = useMutation({
    mutationFn: (payload: AssessmentInput) => api.updateAssessment(token!, id, payload),
    onSuccess: () => {
      setNotice('Assessment saved');
      qc.invalidateQueries({ queryKey: ['assessment', id] });
      qc.invalidateQueries({ queryKey: ['assessments'] });
    },
    onError: (error) => setNotice(error instanceof Error ? error.message : 'Could not save assessment'),
  });

  const attachBankMut = useMutation({
    mutationFn: async () => {
      await Promise.all(selectedBankIds.map((bankItemId) => api.addFromBank(token!, id, bankItemId, bankSectionId || null)));
    },
    onSuccess: () => {
      setNotice(`Attached ${selectedBankIds.length} question${selectedBankIds.length === 1 ? '' : 's'}`);
      setSelectedBankIds([]);
      qc.invalidateQueries({ queryKey: ['assessment', id] });
    },
  });

  const createQuestionMut = useMutation({
    mutationFn: async () => {
      const payload = buildQuestionPayload();
      const bankItem = await api.createBankItem(token!, {
        ...payload,
        difficulty: questionForm.difficulty,
        skill: questionForm.skill || undefined,
        topic: questionForm.topic || undefined,
        tags: questionForm.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      });
      return api.addFromBank(token!, id, bankItem.id, payload.sectionId || null);
    },
    onSuccess: () => {
      setNotice('Question created');
      qc.invalidateQueries({ queryKey: ['assessment', id] });
      qc.invalidateQueries({ queryKey: ['question-bank'] });
      setQuestionOpen(false);
      setQuestionForm((current) => ({ ...current, prompt: '', correctAnswer: current.type === 'TRUE_FALSE' ? 'true' : '0' }));
    },
    onError: (error) => setNotice(error instanceof Error ? error.message : 'Could not create question'),
  });

  const updateQuestionMut = useMutation({
    mutationFn: ({ questionId, sectionId }: { questionId: string; sectionId?: string | null }) =>
      api.updateQuestion(token!, id, questionId, { sectionId: sectionId || null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assessment', id] }),
  });

  const removeQuestionMut = useMutation({
    mutationFn: (questionId: string) => api.removeQuestion(token!, id, questionId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assessment', id] }),
  });

  const createSectionMut = useMutation({
    mutationFn: () =>
      api.createSection(token!, id, {
        title: sectionForm.title,
        durationMins: sectionForm.durationMins ? Number(sectionForm.durationMins) : null,
        instructions: sectionForm.instructions || null,
      }),
    onSuccess: () => {
      setNotice('Syllabus section created');
      qc.invalidateQueries({ queryKey: ['assessment', id] });
      closeSectionModal();
    },
  });

  const updateSectionMut = useMutation({
    mutationFn: ({ sectionId, data }: { sectionId: string; data: Partial<AssessmentSection> }) =>
      api.updateSection(token!, id, sectionId, {
        title: data.title,
        durationMins: data.durationMins,
        instructions: data.instructions,
        orderIndex: data.orderIndex,
      }),
    onSuccess: () => {
      setNotice('Syllabus section saved');
      qc.invalidateQueries({ queryKey: ['assessment', id] });
      closeSectionModal();
    },
  });

  const deleteSectionMut = useMutation({
    mutationFn: (sectionId: string) => api.deleteSection(token!, id, sectionId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assessment', id] }),
  });

  const scheduleMut = useMutation({
    mutationFn: async () => {
      const payload = {
        title: scheduleForm.title,
        startsAt: new Date(scheduleForm.startsAt).toISOString(),
        endsAt: new Date(scheduleForm.endsAt).toISOString(),
        capacity: Number(scheduleForm.capacity) || 100,
      };
      const session = scheduleForm.sessionId
        ? await api.updateSession(token!, scheduleForm.sessionId, payload)
        : await api.createSession(token!, { assessmentId: id, ...payload });
      let enrolled = 0;
      if (selectedCandidates.length > 0) {
        const result = await api.enrollSession(
          token!,
          session.id,
          selectedCandidates.map((candidate) => ({ name: candidate.name, email: candidate.email })),
        );
        enrolled = result.enrolled;
      }
      return { session, enrolled };
    },
    onSuccess: ({ session, enrolled }) => {
      setScheduleForm((current) => ({ ...current, sessionId: session.id }));
      setNotice(enrolled ? `Session saved and ${enrolled} candidate${enrolled === 1 ? '' : 's'} enrolled` : 'Session saved');
      qc.invalidateQueries({ queryKey: ['assessment', id] });
      qc.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (error) => setNotice(error instanceof Error ? error.message : 'Could not schedule exam'),
  });

  const inviteSessionMut = useMutation({
    mutationFn: () =>
      api.inviteSession(token!, invitingSessionId!, {
        candidates: parseInviteCandidates(inviteText),
        message: inviteMessage || undefined,
      }),
    onSuccess: (res) => {
      setNotice(
        res.queued
          ? `Invite queue started for ${res.count ?? 0} candidates (job ${res.jobId ?? 'pending'})`
          : `Invited ${res.invited}, enrolled ${res.enrolled}, created ${res.created}`,
      );
      setInviteText('');
      setInviteMessage('');
      qc.invalidateQueries({ queryKey: ['assessment', id] });
    },
  });

  if (isLoading || !a) {
    return (
      <DashboardShell>
        <div className="h-40 rounded-xl border bg-card animate-pulse" />
      </DashboardShell>
    );
  }

  function assessmentPayload(): AssessmentInput {
    return {
      title: basicsForm.title,
      description: basicsForm.description || null,
      durationMins: Number(basicsForm.durationMins) || 90,
      passingScore: basicsForm.passingScore ? Number(basicsForm.passingScore) : null,
      maxAttempts: Number(basicsForm.maxAttempts) || 1,
      languages: [basicsForm.language],
      published: basicsForm.published,
      proctoringLevel: proctorForm.proctoringLevel,
      shuffleQuestions: proctorForm.shuffleQuestions,
      shuffleOptions: proctorForm.shuffleOptions,
      negativeMarking: Number(proctorForm.negativeMarking) || 0,
      practiceMode: proctorForm.practiceMode,
      lockdownRules: {
        requireIdentity: proctorForm.requireIdentity,
        requireEnvironmentScan: proctorForm.requireEnvironmentScan,
        lockdownBrowser: proctorForm.lockdownBrowser,
        calculator: proctorForm.calculator,
        openBook: proctorForm.openBook,
        preventTabSwitch: proctorForm.preventTabSwitch,
        copyPasteBlocked: proctorForm.copyPasteBlocked,
        fullScreen: proctorForm.fullScreen,
        breaksAllowed: proctorForm.breaksAllowed,
      },
    };
  }

  function optionLines() {
    return questionForm.options
      .split('\n')
      .map((option) => option.trim())
      .filter(Boolean);
  }

  function objectiveAnswer(options: string[]) {
    const raw = questionForm.correctAnswer.trim();
    if (!raw) return undefined;
    if (questionForm.type === 'MULTI_SELECT') {
      return raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => {
          const numeric = Number(item);
          if (Number.isInteger(numeric)) return numeric;
          return options.findIndex((option) => option.toLowerCase() === item.toLowerCase());
        })
        .filter((index) => index >= 0);
    }
    if (questionForm.type === 'TRUE_FALSE') return ['true', 't', 'yes', '1'].includes(raw.toLowerCase());
    const numeric = Number(raw);
    if (Number.isInteger(numeric)) return numeric;
    const index = options.findIndex((option) => option.toLowerCase() === raw.toLowerCase());
    return index >= 0 ? index : 0;
  }

  function buildQuestionPayload(): CreateQuestionInput {
    const type = questionForm.type;
    const points = Number(questionForm.points) || 1;
    const sectionId = questionForm.sectionId || null;
    const base = { type, prompt: questionForm.prompt.trim(), points, sectionId };
    if (type === 'MCQ' || type === 'MULTI_SELECT') {
      const options = optionLines();
      return { ...base, options, correctAnswer: objectiveAnswer(options) };
    }
    if (type === 'TRUE_FALSE') return { ...base, options: ['True', 'False'], correctAnswer: objectiveAnswer([]) };
    if (type === 'CODING') {
      return {
        ...base,
        options: { language: 'javascript' },
        codeTemplate: questionForm.codeTemplate,
        testCases: JSON.parse(questionForm.testCases),
      };
    }
    if (type === 'SQL') {
      return {
        ...base,
        sqlSchema: questionForm.sqlSchema,
        correctAnswer: { expected: questionForm.sqlExpected.trim() },
      };
    }
    return base;
  }

  function toggleBankItem(idToToggle: string) {
    setSelectedBankIds((current) =>
      current.includes(idToToggle) ? current.filter((item) => item !== idToToggle) : [...current, idToToggle],
    );
  }

  function openNewSection() {
    setEditingSectionId(null);
    setSectionForm({ title: '', durationMins: '', instructions: '' });
    setSectionOpen(true);
  }

  function openEditSection(sectionId: string) {
    const section = sectionById.get(sectionId);
    if (!section) return;
    setEditingSectionId(section.id);
    setSectionForm({
      title: section.title,
      durationMins: section.durationMins ? String(section.durationMins) : '',
      instructions: section.instructions || '',
    });
    setSectionOpen(true);
  }

  function closeSectionModal() {
    setSectionOpen(false);
    setEditingSectionId(null);
    setSectionForm({ title: '', durationMins: '', instructions: '' });
  }

  function saveSection() {
    if (editingSectionId) {
      updateSectionMut.mutate({
        sectionId: editingSectionId,
        data: {
          title: sectionForm.title,
          durationMins: sectionForm.durationMins ? Number(sectionForm.durationMins) : null,
          instructions: sectionForm.instructions || null,
        },
      });
      return;
    }
    createSectionMut.mutate();
  }

  function moveSection(index: number, direction: -1 | 1) {
    const current = sections[index];
    const target = sections[index + direction];
    if (!current || !target) return;
    updateSectionMut.mutate({ sectionId: current.id, data: { orderIndex: target.orderIndex } });
    updateSectionMut.mutate({ sectionId: target.id, data: { orderIndex: current.orderIndex } });
  }

  function toggleBatch(batchId: string) {
    setScheduleForm((current) => ({
      ...current,
      selectedBatchIds: current.selectedBatchIds.includes(batchId)
        ? current.selectedBatchIds.filter((idToKeep) => idToKeep !== batchId)
        : [...current.selectedBatchIds, batchId],
    }));
  }

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="border-b border-border/70 bg-background">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div className="flex items-start gap-3">
              <Button variant="ghost" size="sm" onClick={() => router.push('/dashboard/assessments')}>
                <ArrowLeft className="h-4 w-4" /> Back
              </Button>
              <div>
                <h1 className="text-xl font-semibold tracking-tight">Create exam</h1>
                <p className="text-sm text-muted-foreground">
                  {a.published ? 'Published assessment' : 'New assessment'} · saved to workspace
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {notice && <span className="hidden text-xs text-muted-foreground sm:inline">{notice}</span>}
              <Button variant="outline" onClick={() => router.push('/dashboard/assessments')}>Cancel</Button>
              <Button onClick={() => saveAssessmentMut.mutate(assessmentPayload())} disabled={saveAssessmentMut.isPending}>
                <Save className="h-4 w-4" /> Save exam
              </Button>
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-3">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`flex h-11 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors ${
                    active ? 'bg-orange-50 text-orange-600' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  }`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon className="h-4 w-4" /> {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {activeTab === 'basics' && (
          <Card className="mx-auto max-w-5xl">
            <CardHeader>
              <CardTitle className="text-lg">Exam basics</CardTitle>
              <p className="text-sm text-muted-foreground">Name, language, duration, and visibility</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Exam name</Label>
                <Input
                  className="h-11"
                  placeholder="e.g. DSA Fundamentals"
                  value={basicsForm.title}
                  onChange={(e) => setBasicsForm({ ...basicsForm, title: e.target.value })}
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Language</Label>
                  <select
                    className={selectClass}
                    value={basicsForm.language}
                    onChange={(e) => setBasicsForm({ ...basicsForm, language: e.target.value })}
                  >
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                    <option value="ta">Tamil</option>
                    <option value="te">Telugu</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Duration (minutes)</Label>
                  <Input
                    className="h-11"
                    type="number"
                    min={1}
                    value={basicsForm.durationMins}
                    onChange={(e) => setBasicsForm({ ...basicsForm, durationMins: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <select
                    className={selectClass}
                    value={basicsForm.published ? 'published' : 'draft'}
                    onChange={(e) => setBasicsForm({ ...basicsForm, published: e.target.value === 'published' })}
                  >
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Pass mark (%)</Label>
                  <Input
                    className="h-11"
                    type="number"
                    min={0}
                    max={100}
                    value={basicsForm.passingScore}
                    onChange={(e) => setBasicsForm({ ...basicsForm, passingScore: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Max attempts</Label>
                <Input
                  className="h-11"
                  type="number"
                  min={1}
                  value={basicsForm.maxAttempts}
                  onChange={(e) => setBasicsForm({ ...basicsForm, maxAttempts: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Short description</Label>
                <textarea
                  className={`${textareaClass} min-h-28`}
                  placeholder="Shown on student cards..."
                  value={basicsForm.description}
                  onChange={(e) => setBasicsForm({ ...basicsForm, description: e.target.value })}
                />
              </div>
              <div className="flex justify-end">
                <Button onClick={() => saveAssessmentMut.mutate(assessmentPayload())} disabled={saveAssessmentMut.isPending}>
                  <Save className="h-4 w-4" /> Save basics
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {activeTab === 'questions' && (
          <div className="mx-auto grid max-w-6xl gap-5 xl:grid-cols-[1.1fr_0.9fr]">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Attach questions</CardTitle>
                  <p className="text-sm text-muted-foreground">Select from the question bank. Order is attempt order.</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setQuestionOpen(true)}>
                  <Plus className="h-4 w-4" /> Custom
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                {sections.length > 0 && (
                  <div className="max-w-sm space-y-1.5">
                    <Label>Attach into section</Label>
                    <select className={selectClass} value={bankSectionId} onChange={(e) => setBankSectionId(e.target.value)}>
                      <option value="">No section</option>
                      {sections.map((section) => (
                        <option key={section.id} value={section.id}>{section.title}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="space-y-2">
                  {(bank as QuestionBankItem[]).map((item) => (
                    <label
                      key={item.id}
                      className="flex cursor-pointer items-start gap-4 rounded-xl border border-border/80 p-4 transition-colors hover:bg-muted/40"
                    >
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 accent-orange-600"
                        checked={selectedBankIds.includes(item.id)}
                        onChange={() => toggleBankItem(item.id)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{item.prompt}</span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {readableType(item.difficulty || 'medium')} · {item.points} pts · {testCount(item)} tests
                          {item.tags?.length ? ` · ${item.tags.slice(0, 3).join(', ')}` : item.skill ? ` · ${item.skill}` : ''}
                        </span>
                      </span>
                      <Badge variant="outline" className="shrink-0">{item.type}</Badge>
                    </label>
                  ))}
                  {bank.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No bank questions found</p>}
                </div>
                <div className="flex justify-end">
                  <Button onClick={() => attachBankMut.mutate()} disabled={selectedBankIds.length === 0 || attachBankMut.isPending}>
                    <Plus className="h-4 w-4" /> Attach selected
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Attached questions</CardTitle>
                <p className="text-sm text-muted-foreground">{a.questions.length} question{a.questions.length === 1 ? '' : 's'} in this exam</p>
              </CardHeader>
              <CardContent className="space-y-3">
                {a.questions.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Attach questions to make the exam attemptable</p>}
                {a.questions.map((question, index) => (
                  <div key={question.id} className="rounded-xl border border-border/80 p-4">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{question.type}</Badge>
                      <span className="text-xs text-muted-foreground">Q{index + 1} · {question.points} pts</span>
                      {question.bankItem?.difficulty && <Badge variant="secondary">{readableType(question.bankItem.difficulty)}</Badge>}
                      {question.bankItem?.skill && <Badge variant="outline">{question.bankItem.skill}</Badge>}
                      {question.sectionId && sectionById.has(question.sectionId) && <Badge variant="secondary">{sectionById.get(question.sectionId)?.title}</Badge>}
                    </div>
                    <p className="line-clamp-3 text-sm">{question.prompt}</p>
                    <div className="mt-3 flex items-center gap-2">
                      <select
                        className="h-9 min-w-0 flex-1 rounded-lg border border-border/80 bg-background px-2 text-xs"
                        value={question.sectionId || ''}
                        onChange={(e) => updateQuestionMut.mutate({ questionId: question.id, sectionId: e.target.value || null })}
                      >
                        <option value="">No section</option>
                        {sections.map((section) => (
                          <option key={section.id} value={section.id}>{section.title}</option>
                        ))}
                      </select>
                      <Button variant="ghost" size="icon-sm" onClick={() => removeQuestionMut.mutate(question.id)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === 'syllabus' && (
          <Card className="mx-auto max-w-5xl">
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle className="text-lg">Syllabus sections</CardTitle>
                <p className="text-sm text-muted-foreground">Create sections and map questions into them.</p>
              </div>
              <Button size="sm" onClick={openNewSection}>
                <Plus className="h-4 w-4" /> New section
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {sections.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No syllabus sections configured</p>}
              {sections.map((section, index) => (
                <div key={section.id} className="flex items-start justify-between gap-4 rounded-xl border border-border/80 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">Section {index + 1}</Badge>
                      <span className="font-semibold">{section.title}</span>
                      {section.durationMins ? <Badge variant="outline">{section.durationMins} min</Badge> : null}
                      <span className="text-xs text-muted-foreground">{section._count?.questions ?? 0} questions</span>
                    </div>
                    {section.instructions && <p className="line-clamp-2 text-sm text-muted-foreground">{section.instructions}</p>}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="icon-sm" disabled={index === 0} onClick={() => moveSection(index, -1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon-sm" disabled={index === sections.length - 1} onClick={() => moveSection(index, 1)}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => openEditSection(section.id)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => deleteSectionMut.mutate(section.id)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {activeTab === 'schedule' && (
          <div className="mx-auto max-w-5xl space-y-5">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Availability window</CardTitle>
                <p className="text-sm text-muted-foreground">When students can start this exam</p>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Opens</Label>
                  <Input
                    className="h-11"
                    type="datetime-local"
                    value={scheduleForm.startsAt}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, startsAt: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Closes</Label>
                  <Input
                    className="h-11"
                    type="datetime-local"
                    value={scheduleForm.endsAt}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, endsAt: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Session title</Label>
                  <Input
                    className="h-11"
                    value={scheduleForm.title}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, title: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Capacity</Label>
                  <Input
                    className="h-11"
                    type="number"
                    min={1}
                    value={scheduleForm.capacity}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, capacity: e.target.value })}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Assign to batches</CardTitle>
                <p className="text-sm text-muted-foreground">Who can see and attempt this exam</p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  {batches.map((batch) => (
                    <label key={batch.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-border/80 p-4">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-orange-600"
                        checked={scheduleForm.selectedBatchIds.includes(batch.id)}
                        onChange={() => toggleBatch(batch.id)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{batch.code || batch.name}</span>
                        <span className="text-xs text-muted-foreground">{batch._count.users} users</span>
                      </span>
                    </label>
                  ))}
                </div>
                {batches.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No batches found</p>}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
                  <p className="text-sm text-muted-foreground">
                    {selectedCandidates.length} student{selectedCandidates.length === 1 ? '' : 's'} selected from batches
                  </p>
                  <Button onClick={() => scheduleMut.mutate()} disabled={!scheduleForm.title || scheduleMut.isPending}>
                    <CalendarDays className="h-4 w-4" /> {scheduleForm.sessionId ? 'Update session' : 'Create session'} & enroll
                  </Button>
                </div>
              </CardContent>
            </Card>

            {a.sessions?.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Recent sessions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {a.sessions.map((session) => (
                    <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 p-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold">{session.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(session.startsAt).toLocaleString()} · {session.capacity} seats · {session._count?.enrollments ?? 0} enrolled
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={session.status === 'LIVE' ? 'live' : 'secondary'}>{session.status}</Badge>
                        <Button size="sm" variant="outline" onClick={() => setInvitingSessionId(session.id)}>
                          <Mail className="h-4 w-4" /> Invite
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {activeTab === 'proctoring' && (
          <Card className="mx-auto max-w-5xl">
            <CardHeader>
              <CardTitle className="text-lg">Proctoring controls</CardTitle>
              <p className="text-sm text-muted-foreground">Identity checks, browser rules, and grading behavior</p>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Monitoring level</Label>
                  <select
                    className={selectClass}
                    value={proctorForm.proctoringLevel}
                    onChange={(e) => setProctorForm({ ...proctorForm, proctoringLevel: e.target.value })}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="strict">Strict</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Negative marking</Label>
                  <Input
                    className="h-11"
                    type="number"
                    min={0}
                    value={proctorForm.negativeMarking}
                    onChange={(e) => setProctorForm({ ...proctorForm, negativeMarking: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <ToggleRow label="Identity verification" checked={proctorForm.requireIdentity} onChange={(checked) => setProctorForm({ ...proctorForm, requireIdentity: checked })} />
                <ToggleRow label="Room/environment scan" checked={proctorForm.requireEnvironmentScan} onChange={(checked) => setProctorForm({ ...proctorForm, requireEnvironmentScan: checked })} />
                <ToggleRow label="Lockdown browser" checked={proctorForm.lockdownBrowser} onChange={(checked) => setProctorForm({ ...proctorForm, lockdownBrowser: checked })} />
                <ToggleRow label="Prevent tab switching" checked={proctorForm.preventTabSwitch} onChange={(checked) => setProctorForm({ ...proctorForm, preventTabSwitch: checked })} />
                <ToggleRow label="Block copy/paste" checked={proctorForm.copyPasteBlocked} onChange={(checked) => setProctorForm({ ...proctorForm, copyPasteBlocked: checked })} />
                <ToggleRow label="Full screen required" checked={proctorForm.fullScreen} onChange={(checked) => setProctorForm({ ...proctorForm, fullScreen: checked })} />
                <ToggleRow label="Calculator allowed" checked={proctorForm.calculator} onChange={(checked) => setProctorForm({ ...proctorForm, calculator: checked })} />
                <ToggleRow label="Open book" checked={proctorForm.openBook} onChange={(checked) => setProctorForm({ ...proctorForm, openBook: checked })} />
                <ToggleRow label="Shuffle questions" checked={proctorForm.shuffleQuestions} onChange={(checked) => setProctorForm({ ...proctorForm, shuffleQuestions: checked })} />
                <ToggleRow label="Shuffle options" checked={proctorForm.shuffleOptions} onChange={(checked) => setProctorForm({ ...proctorForm, shuffleOptions: checked })} />
                <ToggleRow label="Practice mode" checked={proctorForm.practiceMode} onChange={(checked) => setProctorForm({ ...proctorForm, practiceMode: checked })} />
                <ToggleRow label="Breaks allowed" checked={proctorForm.breaksAllowed} onChange={(checked) => setProctorForm({ ...proctorForm, breaksAllowed: checked })} />
              </div>
              <div className="flex justify-end">
                <Button onClick={() => saveAssessmentMut.mutate(assessmentPayload())} disabled={saveAssessmentMut.isPending}>
                  <ShieldCheck className="h-4 w-4" /> Save proctoring
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {questionOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden">
            <CardHeader><CardTitle className="text-base">Add question</CardTitle></CardHeader>
            <CardContent className="flex-1 space-y-4 overflow-y-auto">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Type</Label>
                  <select
                    className={selectClass}
                    value={questionForm.type}
                    onChange={(e) => setQuestionForm({ ...questionForm, type: e.target.value, correctAnswer: e.target.value === 'TRUE_FALSE' ? 'true' : '0' })}
                  >
                    <option value="MCQ">MCQ</option>
                    <option value="MULTI_SELECT">Multi select</option>
                    <option value="TRUE_FALSE">True/false</option>
                    <option value="ESSAY">Essay</option>
                    <option value="CODING">Coding</option>
                    <option value="SQL">SQL</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Points</Label>
                  <Input className="h-11" type="number" min={1} value={questionForm.points} onChange={(e) => setQuestionForm({ ...questionForm, points: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Section</Label>
                  <select className={selectClass} value={questionForm.sectionId} onChange={(e) => setQuestionForm({ ...questionForm, sectionId: e.target.value })}>
                    <option value="">No section</option>
                    {sections.map((section) => (
                      <option key={section.id} value={section.id}>{section.title}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>Level</Label>
                  <select className={selectClass} value={questionForm.difficulty} onChange={(e) => setQuestionForm({ ...questionForm, difficulty: e.target.value })}>
                    <option value="EASY">Easy</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HARD">Hard</option>
                    <option value="EXPERT">Expert</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Skill</Label>
                  <select className={selectClass} value={questionForm.skill} onChange={(e) => setQuestionForm({ ...questionForm, skill: e.target.value })}>
                    <option value="General">General</option>
                    <option value="DSA">DSA</option>
                    <option value="Arrays">Arrays</option>
                    <option value="Hash map">Hash map</option>
                    <option value="Dynamic programming">Dynamic programming</option>
                    <option value="JavaScript">JavaScript</option>
                    <option value="Python">Python</option>
                    <option value="SQL">SQL</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Topic</Label>
                  <Input className="h-11" value={questionForm.topic} onChange={(e) => setQuestionForm({ ...questionForm, topic: e.target.value })} placeholder="e.g. Two pointers" />
                </div>
                <div className="space-y-1.5">
                  <Label>Tags</Label>
                  <Input className="h-11" value={questionForm.tags} onChange={(e) => setQuestionForm({ ...questionForm, tags: e.target.value })} placeholder="arrays, easy" />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Prompt</Label>
                <textarea className={`${textareaClass} min-h-24`} value={questionForm.prompt} onChange={(e) => setQuestionForm({ ...questionForm, prompt: e.target.value })} />
              </div>

              {(questionForm.type === 'MCQ' || questionForm.type === 'MULTI_SELECT') && (
                <>
                  <div className="space-y-1.5">
                    <Label>Options</Label>
                    <textarea className={`${textareaClass} min-h-32`} value={questionForm.options} onChange={(e) => setQuestionForm({ ...questionForm, options: e.target.value })} />
                    <p className="text-xs text-muted-foreground">Enter one option per line. For a standard MCQ, add 4 options.</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label>{questionForm.type === 'MULTI_SELECT' ? 'Correct answers' : 'Correct answer'}</Label>
                    <Input value={questionForm.correctAnswer} onChange={(e) => setQuestionForm({ ...questionForm, correctAnswer: e.target.value })} placeholder={questionForm.type === 'MULTI_SELECT' ? '0,2' : '0'} />
                    <p className="text-xs text-muted-foreground">Use option number starting from 0, or type the exact option text.</p>
                  </div>
                </>
              )}

              {questionForm.type === 'TRUE_FALSE' && (
                <div className="space-y-1.5">
                  <Label>Correct answer</Label>
                  <select className={selectClass} value={questionForm.correctAnswer} onChange={(e) => setQuestionForm({ ...questionForm, correctAnswer: e.target.value })}>
                    <option value="true">True</option>
                    <option value="false">False</option>
                  </select>
                </div>
              )}

              {questionForm.type === 'CODING' && (
                <>
                  <div className="space-y-1.5">
                    <Label>Code template</Label>
                    <textarea className={`${textareaClass} min-h-36 font-mono`} value={questionForm.codeTemplate} onChange={(e) => setQuestionForm({ ...questionForm, codeTemplate: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Test cases JSON</Label>
                    <textarea className={`${textareaClass} min-h-32 font-mono`} value={questionForm.testCases} onChange={(e) => setQuestionForm({ ...questionForm, testCases: e.target.value })} />
                  </div>
                </>
              )}

              {questionForm.type === 'SQL' && (
                <>
                  <div className="space-y-1.5">
                    <Label>SQL schema</Label>
                    <textarea className={`${textareaClass} min-h-24 font-mono`} value={questionForm.sqlSchema} onChange={(e) => setQuestionForm({ ...questionForm, sqlSchema: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Expected query</Label>
                    <textarea className={`${textareaClass} min-h-20 font-mono`} value={questionForm.sqlExpected} onChange={(e) => setQuestionForm({ ...questionForm, sqlExpected: e.target.value })} />
                  </div>
                </>
              )}
            </CardContent>
            <div className="flex gap-2 border-t border-border/70 p-4">
              <Button className="flex-1" onClick={() => createQuestionMut.mutate()} disabled={!questionForm.prompt.trim() || createQuestionMut.isPending}>
                <Save className="h-4 w-4" /> Create question
              </Button>
              <Button variant="outline" onClick={() => setQuestionOpen(false)}>Cancel</Button>
            </div>
          </Card>
        </div>
      )}

      {sectionOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md">
            <CardHeader><CardTitle className="text-base">{editingSectionId ? 'Edit section' : 'Create section'}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Title</Label>
                <Input className="h-11" value={sectionForm.title} onChange={(e) => setSectionForm({ ...sectionForm, title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Duration (minutes)</Label>
                <Input className="h-11" type="number" min={1} value={sectionForm.durationMins} onChange={(e) => setSectionForm({ ...sectionForm, durationMins: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Instructions</Label>
                <textarea className={`${textareaClass} min-h-24`} value={sectionForm.instructions} onChange={(e) => setSectionForm({ ...sectionForm, instructions: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={saveSection} disabled={!sectionForm.title || createSectionMut.isPending || updateSectionMut.isPending}>
                  <Save className="h-4 w-4" /> Save
                </Button>
                <Button variant="outline" onClick={closeSectionModal}>
                  <X className="h-4 w-4" /> Cancel
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {invitingSessionId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-lg">
            <CardHeader><CardTitle className="text-base">Send invites</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Candidates</Label>
                <textarea
                  className={`${textareaClass} min-h-32 font-mono`}
                  placeholder="Name, email@example.com&#10;candidate@example.com"
                  value={inviteText}
                  onChange={(e) => setInviteText(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Message</Label>
                <textarea className={`${textareaClass} min-h-20`} value={inviteMessage} onChange={(e) => setInviteMessage(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => inviteSessionMut.mutate()} disabled={!inviteText || inviteSessionMut.isPending}>
                  <Mail className="h-4 w-4" /> Send invites
                </Button>
                <Button variant="outline" onClick={() => setInvitingSessionId(null)}>Close</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/80 p-4">
      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
        <CheckCircle2 className={`h-4 w-4 shrink-0 ${checked ? 'text-orange-600' : 'text-muted-foreground/50'}`} />
        {label}
      </span>
      <input type="checkbox" className="h-5 w-5 accent-orange-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
