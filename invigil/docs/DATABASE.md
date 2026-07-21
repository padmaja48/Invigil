# Database Schema & ER Model

## Entity Relationship (Core)

```mermaid
erDiagram
  Organization ||--o{ User : has
  Organization ||--o{ Assessment : owns
  Organization ||--o{ Department : has
  Organization ||--o{ Batch : has

  User ||--o{ Enrollment : receives
  User ||--o{ Attempt : takes
  User }o--|| Role : assigned

  Assessment ||--o{ AssessmentSection : contains
  Assessment ||--o{ QuestionPool : uses
  QuestionBank ||--o{ Question : stores

  Assessment ||--o{ AssessmentSession : scheduled
  AssessmentSession ||--o{ Enrollment : has
  AssessmentSession ||--o{ Attempt : generates

  Attempt ||--o{ Answer : contains
  Attempt ||--o{ ProctorEvent : flagged
  Attempt ||--o{ Recording : stores
  Attempt ||--|| Result : produces

  ProctorEvent ||--o{ Appeal : disputed
```

## Role Enum
`SUPER_ADMIN | TRAINER | INVIGILATOR | CANDIDATE | EVALUATOR | OBSERVER`

## Question Type Enum
`MCQ | MULTI_SELECT | TRUE_FALSE | FILL_BLANK | ESSAY | NUMERICAL | CODING | SQL | MATCHING | DRAG_DROP | CASE_STUDY | AUDIO | VIDEO | SIMULATION`

## Key Indexes
- `attempts(session_id, status)` — live monitoring
- `proctor_events(attempt_id, created_at)` — timeline
- `enrollments(session_id, candidate_id)` — unique
- `users(organization_id, email)` — unique per org
- `audit_logs(organization_id, created_at)` — compliance queries

See `apps/api/prisma/schema.prisma` for full Prisma definition.
