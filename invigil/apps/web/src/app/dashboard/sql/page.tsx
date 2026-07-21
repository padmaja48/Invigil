'use client';

import { QuestionBankManager } from '@/components/dashboard/question-bank-manager';

export default function Page() {
  return (
    <QuestionBankManager
      title="SQL Tests"
      breadcrumb="SQL Tests"
      description="PostgreSQL-style SQL evaluation with schema reference and expected output matching."
      typeFilter="SQL"
      defaultType="SQL"
      showSqlFields
    />
  );
}
