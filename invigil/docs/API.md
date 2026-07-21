# REST API Documentation (v1)

Base URL: `https://api.invigil.example/v1`

## Authentication

| Method | Path | Description |
|--------|------|-------------|
| POST | `/auth/register` | Org signup (super admin) |
| POST | `/auth/login` | Email + password |
| POST | `/auth/google` | Google OAuth token exchange |
| POST | `/auth/otp/request` | Send OTP email |
| POST | `/auth/otp/verify` | Verify OTP → tokens |
| POST | `/auth/refresh` | Rotate refresh token |
| POST | `/auth/logout` | Revoke refresh family |
| GET | `/auth/me` | Current user + permissions |

## Organizations (Super Admin)

| Method | Path | Roles |
|--------|------|-------|
| GET/POST | `/organizations` | SUPER_ADMIN |
| PATCH | `/organizations/:id` | SUPER_ADMIN, org admin |
| GET | `/organizations/:id/branding` | All staff |

## Users & Batches

| Method | Path | Roles |
|--------|------|-------|
| GET/POST | `/users` | TRAINER, SUPER_ADMIN |
| POST | `/users/bulk-import` | TRAINER (CSV/Excel) |
| GET/POST | `/departments` | TRAINER |
| GET/POST | `/batches` | TRAINER |
| GET | `/users/:id/activity` | TRAINER, INVIGILATOR |

## Assessments

| Method | Path | Roles |
|--------|------|-------|
| GET/POST | `/assessments` | TRAINER |
| GET/PATCH | `/assessments/:id` | TRAINER |
| POST | `/assessments/:id/sections` | TRAINER |
| POST | `/assessments/:id/publish` | TRAINER |

## Question Bank

| Method | Path | Roles |
|--------|------|-------|
| GET/POST | `/question-bank` | TRAINER |
| POST | `/question-bank/import` | TRAINER |
| GET | `/question-bank/search` | TRAINER (Meilisearch) |

## Sessions & Scheduling

| Method | Path | Roles |
|--------|------|-------|
| GET/POST | `/sessions` | TRAINER |
| POST | `/sessions/:id/enroll` | TRAINER (bulk) |
| POST | `/sessions/:id/invite` | TRAINER (email queue) |
| PATCH | `/sessions/:id` | TRAINER, INVIGILATOR |

## Candidate Delivery

| Method | Path | Roles |
|--------|------|-------|
| GET | `/candidate/sessions` | CANDIDATE |
| POST | `/attempts/:sessionId/start` | CANDIDATE |
| PATCH | `/attempts/:id/answers` | CANDIDATE (autosave) |
| POST | `/attempts/:id/submit` | CANDIDATE |
| GET | `/attempts/:id/status` | CANDIDATE, INVIGILATOR |

## Proctoring

| Method | Path | Roles |
|--------|------|-------|
| POST | `/proctoring/events` | CANDIDATE (client SDK) |
| POST | `/identity/verify` | CANDIDATE |
| GET | `/proctoring/sessions/:id/live` | INVIGILATOR, OBSERVER |
| POST | `/proctoring/attempts/:id/intervene` | INVIGILATOR |
| GET | `/proctoring/queue` | INVIGILATOR |

## Evaluation

| Method | Path | Roles |
|--------|------|-------|
| POST | `/evaluate/coding/:answerId` | System (queue) |
| POST | `/evaluate/sql/:answerId` | System (queue) |
| GET | `/grading/queue` | EVALUATOR |
| POST | `/grading/tasks/:id` | EVALUATOR |
| POST | `/evaluate/ai/essay` | EVALUATOR (assist) |

## Analytics & Reports

| Method | Path | Roles |
|--------|------|-------|
| GET | `/analytics/session/:id` | TRAINER, INVIGILATOR |
| GET | `/analytics/assessment/:id/items` | TRAINER |
| GET | `/reports/session/:id/export` | TRAINER (CSV/Excel) |

## Webhooks

| Method | Path | Roles |
|--------|------|-------|
| GET/POST | `/webhooks` | SUPER_ADMIN |
| GET | `/webhooks/deliveries` | SUPER_ADMIN |

## WebSocket Events (Socket.IO)

**Namespaces:** `/session`, `/attempt`, `/user`

| Event | Direction | Payload |
|-------|-----------|---------|
| `proctor:event` | C→S | AI/browser incident |
| `proctor:action` | S→C | warn/pause/resume/terminate |
| `session:roster` | S→All | enrollment status update |
| `attempt:autosaved` | S→C | confirmation |
| `notification` | S→User | inbox item |
