'use client';

import { QuestionBankManager } from '@/components/dashboard/question-bank-manager';

export default function Page() {
  return (
    <QuestionBankManager
      title="Coding Tests"
      breadcrumb="Coding Tests"
      description="Multi-language online compiler with hidden test cases and auto-grading."
      typeFilter="CODING"
      defaultType="CODING"
      showCodingFields
    />
  );
}
