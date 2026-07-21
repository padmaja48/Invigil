'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, QuestionBankImportResult, QuestionBankItem } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DataTable } from '@/components/dashboard/data-table';
import { Card, CardContent } from '@/components/ui/card';

type Props = {
  title: string;
  description: string;
  breadcrumb: string;
  typeFilter?: string;
  defaultType?: string;
  showCodingFields?: boolean;
  showSqlFields?: boolean;
};

const IMPORT_TEMPLATE = [
  'type,prompt,options,correctAnswer,points,negativeMarks,difficulty,skill,topic,tags,codeTemplate,testCases,language',
  '"MCQ","Which SQL clause filters rows before grouping?","WHERE|HAVING|GROUP BY","0","1","0","EASY","SQL","Filtering","sql|basics","","",""',
  '"TRUE_FALSE","JavaScript runs in browsers.","","true","1","0","EASY","JavaScript","Basics","javascript","","",""',
  '"ESSAY","Describe how you handle production incidents.","","","5","0","MEDIUM","Operations","Incident response","ops","","",""',
  '"CODING","Reverse a string.","","","3","0","MEDIUM","JavaScript","Strings","coding","function solution(input) { return input.split("""").reverse().join(""""); }","[{""input"":""hello"",""expected"":""olleh"",""public"":true}]","javascript"',
].join('\n');

function downloadTemplate() {
  const blob = new Blob([IMPORT_TEMPLATE], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'question-bank-import-template.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function fileFormat(file: File): 'csv' | 'json' | 'xlsx' {
  const name = file.name.toLowerCase();
  if (name.endsWith('.json')) return 'json';
  if (name.endsWith('.xlsx')) return 'xlsx';
  return 'csv';
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < bytes.byteLength; index++) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

export function QuestionBankManager({
  title,
  description,
  breadcrumb,
  typeFilter,
  defaultType = 'MCQ',
  showCodingFields = false,
  showSqlFields = false,
}: Props) {
  const { token } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [importReport, setImportReport] = useState<QuestionBankImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [form, setForm] = useState({
    type: defaultType,
    prompt: '',
    skill: '',
    difficulty: 'MEDIUM',
    codeTemplate: 'function solution(input) {\n  // your code\n}',
    testCases: '[{"input":"hello","expected":"olleh","public":true}]',
    sqlSchema: 'CREATE TABLE users (id INT, name TEXT);',
    correctAnswer: 'SELECT name FROM users ORDER BY name;',
  });

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['question-bank', typeFilter, searchQ],
    queryFn: () => api.questionBank(token!, typeFilter, searchQ || undefined),
    enabled: !!token,
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.createBankItem(token!, {
        type: form.type,
        prompt: form.prompt,
        skill: form.skill || undefined,
        difficulty: form.difficulty,
        codeTemplate: showCodingFields ? form.codeTemplate : undefined,
        testCases: showCodingFields ? JSON.parse(form.testCases) : undefined,
        sqlSchema: showSqlFields ? form.sqlSchema : undefined,
        correctAnswer: showSqlFields ? { expected: form.correctAnswer } : undefined,
        options: showCodingFields ? { language: 'javascript' } : undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['question-bank'] });
      setOpen(false);
      setForm((f) => ({ ...f, prompt: '' }));
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.deleteBankItem(token!, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['question-bank'] }),
  });

  const importMut = useMutation({
    mutationFn: (payload: { format: 'csv' | 'json' | 'xlsx'; content: string; filename?: string }) =>
      api.importQuestionBank(token!, payload),
    onSuccess: (report) => {
      setImportReport(report);
      setImportError(null);
      qc.invalidateQueries({ queryKey: ['question-bank'] });
    },
    onError: (e) => {
      setImportError(e instanceof Error ? e.message : 'Import failed');
      setImportReport(null);
    },
  });

  const rows = items as QuestionBankItem[];

  async function handleImportFile(file?: File) {
    if (!file) return;
    const format = fileFormat(file);
    const content = format === 'xlsx' ? arrayBufferToBase64(await file.arrayBuffer()) : await file.text();
    importMut.mutate({ format, content, filename: file.name });
  }

  return (
    <DashboardShell>
      <PageHeader
        title={title}
        description={description}
        breadcrumbs={[{ label: breadcrumb }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={downloadTemplate}>
              <Download className="h-4 w-4 mr-1.5" /> Template
            </Button>
            <label className="inline-flex h-9 cursor-pointer items-center rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted">
              <Upload className="h-4 w-4 mr-1.5" /> Import
              <input
                type="file"
                accept=".csv,.json,.xlsx,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                onChange={(e) => handleImportFile(e.target.files?.[0])}
              />
            </label>
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4 mr-1.5" /> Add question
            </Button>
          </div>
        }
      />

      <div className="mb-4 max-w-md">
        <Input
          placeholder="Search questions by prompt, skill, topic, tags…"
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          className="h-10"
        />
      </div>

      {(importReport || importError || importMut.isPending) && (
        <Card className="mb-6">
          <CardContent className="p-6 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={importError ? 'destructive' : importReport?.failed ? 'warning' : 'success'}>
                {importMut.isPending ? 'Importing' : importError ? 'Failed' : `${importReport?.created || 0}/${importReport?.total || 0} created`}
              </Badge>
              {importReport?.failed ? <span className="text-sm text-muted-foreground">{importReport.failed} rows need attention</span> : null}
            </div>
            {importError && <p className="text-sm text-destructive">{importError}</p>}
            {importReport?.rows?.length ? (
              <div className="max-h-56 overflow-auto rounded-lg border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted text-muted-foreground">
                    <tr>
                      <th className="p-2">Row</th>
                      <th className="p-2">Type</th>
                      <th className="p-2">Question</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importReport.rows.map((row) => (
                      <tr key={row.row} className="border-t">
                        <td className="p-2">{row.row}</td>
                        <td className="p-2">{row.type || '—'}</td>
                        <td className="p-2">{row.prompt || '—'}</td>
                        <td className={row.success ? 'p-2 text-success' : 'p-2 text-destructive'}>
                          {row.success ? 'Created' : row.error}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}

      {open && (
        <Card className="mb-6">
          <CardContent className="p-6 space-y-4">
            <div className="space-y-1.5">
              <Label>Prompt</Label>
              <Input value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder="Question text" />
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Skill / topic</Label>
                <Input value={form.skill} onChange={(e) => setForm({ ...form, skill: e.target.value })} placeholder="e.g. Algorithms" />
              </div>
              <div className="space-y-1.5">
                <Label>Difficulty</Label>
                <select
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={form.difficulty}
                  onChange={(e) => setForm({ ...form, difficulty: e.target.value })}
                >
                  {['EASY', 'MEDIUM', 'HARD', 'EXPERT'].map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
            </div>
            {showCodingFields && (
              <>
                <div className="space-y-1.5">
                  <Label>Starter code (JavaScript)</Label>
                  <textarea
                    className="w-full min-h-[120px] rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                    value={form.codeTemplate}
                    onChange={(e) => setForm({ ...form, codeTemplate: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Test cases (JSON)</Label>
                  <textarea
                    className="w-full min-h-[80px] rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                    value={form.testCases}
                    onChange={(e) => setForm({ ...form, testCases: e.target.value })}
                  />
                </div>
              </>
            )}
            {showSqlFields && (
              <>
                <div className="space-y-1.5">
                  <Label>Schema</Label>
                  <textarea
                    className="w-full min-h-[80px] rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                    value={form.sqlSchema}
                    onChange={(e) => setForm({ ...form, sqlSchema: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Expected query / output</Label>
                  <textarea
                    className="w-full min-h-[60px] rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                    value={form.correctAnswer}
                    onChange={(e) => setForm({ ...form, correctAnswer: e.target.value })}
                  />
                </div>
              </>
            )}
            <div className="flex gap-2">
              <Button onClick={() => createMut.mutate()} disabled={!form.prompt || createMut.isPending}>Save</Button>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <DataTable
        loading={isLoading}
        data={rows}
        columns={[
          { key: 'prompt', header: 'Question', cell: (r) => <span className="font-medium line-clamp-2 max-w-md">{r.prompt}</span> },
          { key: 'type', header: 'Type', cell: (r) => <Badge variant="secondary">{r.type}</Badge> },
          { key: 'skill', header: 'Skill', cell: (r) => <span className="text-muted-foreground">{r.skill || '—'}</span> },
          { key: 'difficulty', header: 'Difficulty', cell: (r) => <Badge variant="outline">{r.difficulty}</Badge> },
          {
            key: 'actions',
            header: '',
            cell: (r) => (
              <Button variant="ghost" size="sm" onClick={() => deleteMut.mutate(r.id)}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            ),
          },
        ]}
        toolbar={<span className="text-sm font-semibold">{rows.length} questions</span>}
      />
    </DashboardShell>
  );
}
