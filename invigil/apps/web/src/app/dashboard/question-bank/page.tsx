'use client';

import { QuestionBankManager } from '@/components/dashboard/question-bank-manager';

export default function Page() {
  return (
    <QuestionBankManager
      title="Question Bank"
      breadcrumb="Question Bank"
      description="Centralized repository for MCQ, coding, SQL, and essay questions with difficulty tags and skill mapping."
    />
  );
}
