import {
  AttemptStatus,
  Difficulty,
  PrismaClient,
  ProctorSeverity,
  QuestionType,
  ResultStatus,
  Role,
  SessionStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';

const prisma = new PrismaClient();
const DEMO_SLUG = 'invigil-demo';
const DEMO_IMAGE =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l0zP2wAAAABJRU5ErkJggg==';

function hoursFromNow(hours: number) {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

function minutesFromNow(minutes: number) {
  return new Date(Date.now() + minutes * 60 * 1000);
}

function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

async function clearDemoOrg() {
  const org = await prisma.organization.findUnique({ where: { slug: DEMO_SLUG } });
  if (!org) return;

  const organizationId = org.id;
  const userWhere = { organizationId };
  const sessionWhere = { organizationId };
  const attemptWhere = { session: sessionWhere };

  await prisma.webhookDelivery.deleteMany({ where: { webhook: { organizationId } } });
  await prisma.webhook.deleteMany({ where: { organizationId } });
  await prisma.auditLog.deleteMany({ where: { organizationId } });
  await prisma.notificationPreference.deleteMany({ where: { user: userWhere } });
  await prisma.notification.deleteMany({ where: { user: userWhere } });
  await prisma.gradingTask.deleteMany({ where: { result: { attempt: attemptWhere } } });
  await prisma.result.deleteMany({ where: { attempt: attemptWhere } });
  await prisma.recording.deleteMany({ where: { attempt: attemptWhere } });
  await prisma.appeal.deleteMany({ where: { event: { attempt: attemptWhere } } });
  await prisma.proctorEvent.deleteMany({ where: { attempt: attemptWhere } });
  await prisma.answer.deleteMany({ where: { attempt: attemptWhere } });
  await prisma.attempt.deleteMany({ where: attemptWhere });
  await prisma.identityVerification.deleteMany({ where: { session: sessionWhere } });
  await prisma.environmentScan.deleteMany({ where: { session: sessionWhere } });
  await prisma.enrollment.deleteMany({ where: { session: sessionWhere } });
  await prisma.questionPoolItem.deleteMany({ where: { pool: { assessment: { organizationId } } } });
  await prisma.questionPool.deleteMany({ where: { assessment: { organizationId } } });
  await prisma.question.deleteMany({ where: { assessment: { organizationId } } });
  await prisma.assessmentSection.deleteMany({ where: { assessment: { organizationId } } });
  await prisma.assessmentSession.deleteMany({ where: sessionWhere });
  await prisma.assessment.deleteMany({ where: { organizationId } });
  await prisma.questionBankItem.deleteMany({ where: { organizationId } });
  await prisma.refreshToken.deleteMany({ where: { user: userWhere } });
  await prisma.passwordResetToken.deleteMany({ where: { user: userWhere } });
  await prisma.user.deleteMany({ where: userWhere });
  await prisma.batch.deleteMany({ where: { organizationId } });
  await prisma.department.deleteMany({ where: { organizationId } });
  await prisma.organization.delete({ where: { id: organizationId } });
}

async function createDemoProctorSnapshot() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
  <rect width="640" height="480" fill="#0f172a"/>
  <rect x="16" y="16" width="608" height="448" rx="8" fill="#1e293b" stroke="#334155" stroke-width="2"/>
  <text x="320" y="200" fill="#e2e8f0" font-size="22" text-anchor="middle" font-family="system-ui,sans-serif">Demo proctor snapshot</text>
  <text x="320" y="236" fill="#94a3b8" font-size="14" text-anchor="middle" font-family="system-ui,sans-serif">Webcam frame at time of alert</text>
  <rect x="400" y="280" width="72" height="120" rx="12" fill="#dc2626" opacity="0.85"/>
  <text x="436" y="348" fill="#fff" font-size="11" text-anchor="middle" font-family="system-ui,sans-serif">phone</text>
  <text x="320" y="420" fill="#64748b" font-size="12" text-anchor="middle" font-family="system-ui,sans-serif">AI confidence: 91% — phone_detected</text>
</svg>`;
  const dir = join(process.cwd(), 'uploads', 'proctor', 'seed-demo');
  await mkdir(dir, { recursive: true });
  const key = 'proctor/seed-demo/snapshot.svg';
  await writeFile(join(process.cwd(), 'uploads', key), svg);
  return key;
}

async function createDemoImage(name: string) {
  const dir = join(process.cwd(), 'uploads', 'identity', 'seed-demo');
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${name}.png`);
  await writeFile(path, Buffer.from(DEMO_IMAGE, 'base64'));
  return path;
}

async function main() {
  await clearDemoOrg();

  const [staffPassword, candidatePassword] = await Promise.all([
    argon2.hash('admin1234'),
    argon2.hash('Candidate@123'),
  ]);

  const org = await prisma.organization.create({
    data: {
      name: 'Invigil Demo Corp',
      slug: DEMO_SLUG,
      primaryColor: '#0E9F8E',
      licenseTier: 'enterprise',
      retentionDays: 90,
      ipAllowlist: ['103.22.140.0/24', '122.161.52.18'],
      customDomain: 'assessments.invigil-demo.test',
    },
  });

  const departments = await Promise.all(
    ['Engineering', 'Data Science', 'Operations', 'Campus Hiring'].map((name) =>
      prisma.department.create({ data: { organizationId: org.id, name } }),
    ),
  );
  const deptByName = Object.fromEntries(departments.map((department) => [department.name, department]));

  const batches = await Promise.all([
    prisma.batch.create({
      data: { organizationId: org.id, departmentId: deptByName.Engineering.id, name: 'Hiring Batch A', code: 'HB-A' },
    }),
    prisma.batch.create({
      data: { organizationId: org.id, departmentId: deptByName['Data Science'].id, name: 'Data Fellows 2026', code: 'DF-26' },
    }),
    prisma.batch.create({
      data: { organizationId: org.id, departmentId: deptByName['Campus Hiring'].id, name: 'Campus Drive July', code: 'CD-JUL' },
    }),
  ]);
  const batchByCode = Object.fromEntries(batches.map((batch) => [batch.code, batch]));

  const staff = await Promise.all([
    prisma.user.create({
      data: {
        organizationId: org.id,
        name: 'Asha Menon',
        email: 'admin@invigil.dev',
        role: Role.SUPER_ADMIN,
        passwordHash: staffPassword,
        departmentId: deptByName.Operations.id,
        lastLoginAt: minutesFromNow(-18),
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        name: 'Neha Gupta',
        email: 'trainer@invigil.dev',
        role: Role.TRAINER,
        passwordHash: staffPassword,
        departmentId: deptByName.Engineering.id,
        lastLoginAt: minutesFromNow(-42),
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        name: 'Ravi Iyer',
        email: 'invigilator@invigil.dev',
        role: Role.INVIGILATOR,
        passwordHash: staffPassword,
        departmentId: deptByName.Operations.id,
        lastLoginAt: minutesFromNow(-9),
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        name: 'Kiran Patel',
        email: 'evaluator@invigil.dev',
        role: Role.EVALUATOR,
        passwordHash: staffPassword,
        departmentId: deptByName['Data Science'].id,
        lastLoginAt: hoursFromNow(-2),
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        name: 'Maya Sen',
        email: 'observer@invigil.dev',
        role: Role.OBSERVER,
        passwordHash: staffPassword,
        departmentId: deptByName.Operations.id,
      },
    }),
  ]);
  const [admin, trainer, invigilator, evaluator] = staff;

  const candidateSpecs = [
    ['Priya Sharma', 'priya@example.com', 'Engineering', 'HB-A'],
    ['Arjun Nair', 'arjun@example.com', 'Engineering', 'HB-A'],
    ['Fatima Khan', 'fatima@example.com', 'Data Science', 'DF-26'],
    ['Daniel Osei', 'daniel@example.com', 'Data Science', 'DF-26'],
    ['Meera Reddy', 'meera@example.com', 'Campus Hiring', 'CD-JUL'],
    ['Rohan Verma', 'rohan@example.com', 'Engineering', 'HB-A'],
    ['Sara Joseph', 'sara@example.com', 'Operations', 'CD-JUL'],
    ['Ishaan Bose', 'ishaan@example.com', 'Data Science', 'DF-26'],
    ['Anika Rao', 'anika@example.com', 'Engineering', 'HB-A'],
    ['Vikram Singh', 'vikram@example.com', 'Campus Hiring', 'CD-JUL'],
    ['Nadia Rahman', 'nadia@example.com', 'Data Science', 'DF-26'],
    ['Kabir Malhotra', 'kabir@example.com', 'Engineering', 'HB-A'],
  ] as const;

  const candidates = await Promise.all(
    candidateSpecs.map(([name, email, department, batchCode], index) =>
      prisma.user.create({
        data: {
          organizationId: org.id,
          name,
          email,
          role: Role.CANDIDATE,
          passwordHash: candidatePassword,
          departmentId: deptByName[department].id,
          batchId: batchByCode[batchCode]?.id,
          isActive: index !== 10,
        },
      }),
    ),
  );
  const candidateByEmail = Object.fromEntries(candidates.map((candidate) => [candidate.email, candidate]));

  const bankItems = await Promise.all([
    prisma.questionBankItem.create({
      data: {
        organizationId: org.id,
        createdById: trainer.id,
        type: QuestionType.MCQ,
        prompt: 'Which SQL clause filters rows before grouping?',
        options: ['WHERE', 'HAVING', 'GROUP BY', 'ORDER BY'],
        correctAnswer: 0,
        points: 1,
        difficulty: Difficulty.EASY,
        skill: 'SQL',
        topic: 'Filtering',
        tags: ['sql', 'basics'],
      },
    }),
    prisma.questionBankItem.create({
      data: {
        organizationId: org.id,
        createdById: trainer.id,
        type: QuestionType.MULTI_SELECT,
        prompt: 'Which items are common indicators of assessment integrity risk?',
        options: ['Repeated tab switches', 'Multiple faces detected', 'Approved extra time', 'Blocked paste attempts'],
        correctAnswer: [0, 1, 3],
        points: 2,
        partialMarks: true,
        difficulty: Difficulty.MEDIUM,
        skill: 'Proctoring',
        topic: 'Integrity Signals',
        tags: ['integrity', 'ai-proctoring'],
      },
    }),
    prisma.questionBankItem.create({
      data: {
        organizationId: org.id,
        createdById: trainer.id,
        type: QuestionType.CODING,
        prompt: 'Write a function that returns the first non-repeating character in a string.',
        codeTemplate: 'function solution(input) {\n  // return the first non-repeating character\n}',
        testCases: [
          { input: 'swiss', expected: 'w', public: true },
          { input: 'invigil', expected: 'n', public: true },
          { input: 'aabbcc', expected: '', public: false },
        ],
        points: 3,
        difficulty: Difficulty.HARD,
        skill: 'JavaScript',
        topic: 'Strings',
        tags: ['coding', 'strings'],
      },
    }),
    prisma.questionBankItem.create({
      data: {
        organizationId: org.id,
        createdById: trainer.id,
        type: QuestionType.SQL,
        prompt: 'Find the top 3 products by revenue from an order_items table.',
        sqlSchema: 'CREATE TABLE order_items (product_id INT, quantity INT, unit_price NUMERIC);',
        correctAnswer: { expected: 'select product_id, sum(quantity * unit_price) as revenue from order_items group by product_id order by revenue desc limit 3' },
        points: 3,
        difficulty: Difficulty.MEDIUM,
        skill: 'SQL',
        topic: 'Aggregation',
        tags: ['sql', 'analytics'],
      },
    }),
    prisma.questionBankItem.create({
      data: {
        organizationId: org.id,
        createdById: trainer.id,
        type: QuestionType.ESSAY,
        prompt: 'Explain how you would respond to a suspected production incident during a live assessment.',
        points: 3,
        difficulty: Difficulty.MEDIUM,
        skill: 'Operations',
        topic: 'Incident Response',
        tags: ['ops', 'communication'],
      },
    }),
    prisma.questionBankItem.create({
      data: {
        organizationId: org.id,
        createdById: trainer.id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Published results can be withheld when integrity review is still open.',
        correctAnswer: true,
        points: 1,
        difficulty: Difficulty.EASY,
        skill: 'Compliance',
        topic: 'Result Release',
        tags: ['policy'],
      },
    }),
  ]);

  const technicalAssessment = await prisma.assessment.create({
    data: {
      organizationId: org.id,
      title: 'Enterprise Technical Assessment',
      description: 'Hiring assessment with coding, SQL, scenario writing, and AI proctoring.',
      durationMins: 60,
      passingScore: 60,
      proctoringLevel: 'high',
      published: true,
      maxAttempts: 1,
      lockdownRules: { requireIdentity: true, requireEnvironmentScan: true, lockdownBrowser: true, calculator: false },
      languages: ['en', 'hi'],
      createdById: trainer.id,
    },
  });

  const [coreSection, scenarioSection] = await Promise.all([
    prisma.assessmentSection.create({
      data: {
        assessmentId: technicalAssessment.id,
        title: 'Core Skills',
        durationMins: 35,
        orderIndex: 0,
        instructions: 'Answer all objective and coding questions.',
      },
    }),
    prisma.assessmentSection.create({
      data: {
        assessmentId: technicalAssessment.id,
        title: 'Scenario Response',
        durationMins: 25,
        orderIndex: 1,
        instructions: 'Write concise, structured responses.',
      },
    }),
  ]);

  const techQuestions = await Promise.all([
    prisma.question.create({
      data: {
        assessmentId: technicalAssessment.id,
        sectionId: coreSection.id,
        bankItemId: bankItems[0].id,
        type: QuestionType.MCQ,
        prompt: bankItems[0].prompt,
        options: bankItems[0].options!,
        correctAnswer: bankItems[0].correctAnswer!,
        points: 1,
        orderIndex: 0,
      },
    }),
    prisma.question.create({
      data: {
        assessmentId: technicalAssessment.id,
        sectionId: coreSection.id,
        bankItemId: bankItems[1].id,
        type: QuestionType.MULTI_SELECT,
        prompt: bankItems[1].prompt,
        options: bankItems[1].options!,
        correctAnswer: bankItems[1].correctAnswer!,
        points: 2,
        orderIndex: 1,
      },
    }),
    prisma.question.create({
      data: {
        assessmentId: technicalAssessment.id,
        sectionId: coreSection.id,
        bankItemId: bankItems[2].id,
        type: QuestionType.CODING,
        prompt: bankItems[2].prompt,
        options: { codeTemplate: bankItems[2].codeTemplate, testCases: bankItems[2].testCases },
        points: 3,
        orderIndex: 2,
      },
    }),
    prisma.question.create({
      data: {
        assessmentId: technicalAssessment.id,
        sectionId: coreSection.id,
        bankItemId: bankItems[3].id,
        type: QuestionType.SQL,
        prompt: bankItems[3].prompt,
        options: { sqlSchema: bankItems[3].sqlSchema },
        correctAnswer: bankItems[3].correctAnswer!,
        points: 3,
        orderIndex: 3,
      },
    }),
    prisma.question.create({
      data: {
        assessmentId: technicalAssessment.id,
        sectionId: scenarioSection.id,
        bankItemId: bankItems[4].id,
        type: QuestionType.ESSAY,
        prompt: bankItems[4].prompt,
        points: 3,
        orderIndex: 4,
      },
    }),
  ]);

  const certificationAssessment = await prisma.assessment.create({
    data: {
      organizationId: org.id,
      title: 'Data Fundamentals Certification',
      description: 'Certification exam for SQL, statistics, and data ethics.',
      durationMins: 45,
      passingScore: 70,
      proctoringLevel: 'medium',
      published: true,
      createdById: trainer.id,
      lockdownRules: { requireIdentity: true, requireEnvironmentScan: false, calculator: true },
    },
  });

  const certSection = await prisma.assessmentSection.create({
    data: { assessmentId: certificationAssessment.id, title: 'Data Skills', durationMins: 45, orderIndex: 0 },
  });

  const certQuestions = await Promise.all([
    prisma.question.create({
      data: {
        assessmentId: certificationAssessment.id,
        sectionId: certSection.id,
        type: QuestionType.MCQ,
        prompt: 'The median is more robust than the mean against which condition?',
        options: ['Large sample sizes', 'Outliers', 'Normal distributions', 'Duplicate rows'],
        correctAnswer: 1,
        points: 2,
        orderIndex: 0,
      },
    }),
    prisma.question.create({
      data: {
        assessmentId: certificationAssessment.id,
        sectionId: certSection.id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'A p-value below alpha usually indicates rejecting the null hypothesis.',
        correctAnswer: true,
        points: 2,
        orderIndex: 1,
      },
    }),
    prisma.question.create({
      data: {
        assessmentId: certificationAssessment.id,
        sectionId: certSection.id,
        type: QuestionType.ESSAY,
        prompt: 'Explain why collecting minimal personal data is a strong default in assessments.',
        points: 4,
        orderIndex: 2,
      },
    }),
  ]);

  const practiceAssessment = await prisma.assessment.create({
    data: {
      organizationId: org.id,
      title: 'Candidate Practice Check',
      description: 'Low-stakes browser, camera, and question format practice.',
      durationMins: 20,
      practiceMode: true,
      proctoringLevel: 'low',
      published: true,
      maxAttempts: 3,
      createdById: trainer.id,
      lockdownRules: { requireIdentity: false, requireEnvironmentScan: false },
    },
  });

  await prisma.question.createMany({
    data: [
      {
        assessmentId: practiceAssessment.id,
        type: QuestionType.MCQ,
        prompt: 'Which button submits the exam only after review?',
        options: ['Submit', 'Save draft', 'Flag', 'Next section'],
        correctAnswer: 0,
        points: 1,
        orderIndex: 0,
      },
      {
        assessmentId: practiceAssessment.id,
        type: QuestionType.ESSAY,
        prompt: 'Write a short note confirming your camera and microphone are working.',
        points: 1,
        orderIndex: 1,
      },
    ],
  });

  const pool = await prisma.questionPool.create({
    data: { assessmentId: technicalAssessment.id, name: 'Adaptive integrity pool', pickCount: 2 },
  });
  await prisma.questionPoolItem.createMany({
    data: bankItems.slice(0, 4).map((item) => ({ poolId: pool.id, bankItemId: item.id })),
  });

  const [liveSession, scheduledSession, closedSession, practiceSession] = await Promise.all([
    prisma.assessmentSession.create({
      data: {
        organizationId: org.id,
        assessmentId: technicalAssessment.id,
        title: 'Hiring Batch A - Live Morning Slot',
        startsAt: hoursFromNow(-1),
        endsAt: hoursFromNow(3),
        timezone: 'Asia/Kolkata',
        capacity: 250,
        concurrentLimit: 80,
        status: SessionStatus.LIVE,
        releaseResults: 'reviewed',
        proctorRatio: '1:25',
      },
    }),
    prisma.assessmentSession.create({
      data: {
        organizationId: org.id,
        assessmentId: certificationAssessment.id,
        title: 'Data Certification - Afternoon Slot',
        startsAt: hoursFromNow(4),
        endsAt: hoursFromNow(7),
        timezone: 'Asia/Kolkata',
        capacity: 180,
        concurrentLimit: 60,
        status: SessionStatus.SCHEDULED,
        releaseResults: 'instant_after_review',
        proctorRatio: '1:30',
      },
    }),
    prisma.assessmentSession.create({
      data: {
        organizationId: org.id,
        assessmentId: certificationAssessment.id,
        title: 'Data Certification - Completed Cohort',
        startsAt: daysAgo(4),
        endsAt: daysAgo(4 - 0.125),
        timezone: 'Asia/Kolkata',
        capacity: 120,
        concurrentLimit: 40,
        status: SessionStatus.CLOSED,
        releaseResults: 'published',
        proctorRatio: '1:35',
      },
    }),
    prisma.assessmentSession.create({
      data: {
        organizationId: org.id,
        assessmentId: practiceAssessment.id,
        title: 'Open Practice Window',
        startsAt: daysAgo(1),
        endsAt: hoursFromNow(72),
        timezone: 'Asia/Kolkata',
        capacity: 1000,
        concurrentLimit: 1000,
        status: SessionStatus.LIVE,
        releaseResults: 'instant',
        proctorRatio: 'ai-only',
      },
    }),
  ]);

  for (const candidate of candidates) {
    await prisma.enrollment.create({
      data: {
        sessionId: liveSession.id,
        candidateId: candidate.id,
        status: 'assigned',
        slotLabel: candidate.batchId === batchByCode['HB-A'].id ? 'Morning IST' : 'Overflow IST',
      },
    });
  }

  const liveAttemptEmails = ['priya@example.com', 'arjun@example.com', 'fatima@example.com', 'daniel@example.com', 'meera@example.com'];
  await prisma.enrollment.updateMany({
    where: {
      sessionId: liveSession.id,
      candidate: { email: { in: liveAttemptEmails } },
    },
    data: {
      precheckPassed: true,
      precheckAt: daysAgo(0),
      admittedAt: hoursFromNow(-2),
      status: 'started',
    },
  });

  const waitingDemoEmails = ['sara@example.com', 'ishaan@example.com', 'kabir@example.com'];
  await prisma.enrollment.updateMany({
    where: {
      sessionId: liveSession.id,
      candidate: { email: { in: waitingDemoEmails } },
    },
    data: {
      precheckPassed: true,
      precheckAt: minutesFromNow(-20),
      admittedAt: null,
      status: 'waiting',
    },
  });
  await prisma.enrollment.update({
    where: {
      sessionId_candidateId: {
        sessionId: liveSession.id,
        candidateId: candidateByEmail['sara@example.com'].id,
      },
    },
    data: { extraTimeMinutes: 15, breaksAllowed: true },
  });

  // Fresh precheck demo — not pre-checked, not admitted, not in waiting yet
  await prisma.enrollment.update({
    where: {
      sessionId_candidateId: {
        sessionId: liveSession.id,
        candidateId: candidateByEmail['vikram@example.com'].id,
      },
    },
    data: {
      precheckPassed: false,
      precheckAt: null,
      admittedAt: null,
      status: 'assigned',
    },
  });

  await prisma.assessmentSession.update({
    where: { id: practiceSession.id },
    data: { waitingRoomEnabled: false, requirePrecheck: false },
  });
  for (const candidate of candidates.slice(0, 8)) {
    await prisma.enrollment.create({
      data: { sessionId: scheduledSession.id, candidateId: candidate.id, status: 'invited', slotLabel: 'Afternoon IST' },
    });
  }
  for (const candidate of candidates.slice(0, 9)) {
    await prisma.enrollment.create({
      data: { sessionId: closedSession.id, candidateId: candidate.id, status: 'completed', slotLabel: 'Completed Cohort' },
    });
  }
  for (const candidate of candidates.slice(0, 5)) {
    await prisma.enrollment.create({
      data: { sessionId: practiceSession.id, candidateId: candidate.id, status: 'assigned', slotLabel: 'Self practice' },
    });
  }

  const liveAttempts = await Promise.all([
    createAttempt(liveSession.id, candidateByEmail['priya@example.com'].id, AttemptStatus.IN_PROGRESS, 96, -46, liveSession.endsAt),
    createAttempt(liveSession.id, candidateByEmail['arjun@example.com'].id, AttemptStatus.IN_PROGRESS, 84, -39, liveSession.endsAt),
    createAttempt(liveSession.id, candidateByEmail['fatima@example.com'].id, AttemptStatus.PAUSED, 71, -28, liveSession.endsAt, 'Warning issued by invigilator'),
    createAttempt(liveSession.id, candidateByEmail['daniel@example.com'].id, AttemptStatus.IN_PROGRESS, 62, -17, liveSession.endsAt),
    createAttempt(liveSession.id, candidateByEmail['meera@example.com'].id, AttemptStatus.IN_PROGRESS, 99, -9, liveSession.endsAt),
    createAttempt(
      liveSession.id,
      candidateByEmail['nadia@example.com'].id,
      AttemptStatus.TERMINATED,
      45,
      -55,
      liveSession.endsAt,
      'Terminated by invigilator — repeated policy violations',
    ),
  ]);

  const [, , , phoneDetectedEvent] = await Promise.all([
    createEvent(liveAttempts[1].id, 'tab_switch', ProctorSeverity.MEDIUM, 'Left the exam tab', 'Candidate switched tabs twice within one minute.', 0.72),
    createEvent(liveAttempts[2].id, 'face_absent', ProctorSeverity.HIGH, 'No face detected', 'Camera feed did not contain a face for 18 seconds.', 0.88),
    createEvent(liveAttempts[2].id, 'audio_anomaly', ProctorSeverity.MEDIUM, 'Unexpected audio detected', 'Background conversation detected.', 0.64),
    createEvent(liveAttempts[3].id, 'phone_detected', ProctorSeverity.CRITICAL, 'Phone-like object detected', 'Object detected in lower-right frame.', 0.91),
  ]);

  await prisma.appeal.create({
    data: {
      eventId: phoneDetectedEvent.id,
      note: 'The detected object was an approved medical device, not a phone. Requesting alert dismissal.',
      status: 'open',
    },
  });
  await prisma.proctorEvent.update({
    where: { id: phoneDetectedEvent.id },
    data: { disputed: true },
  });

  const demoSnapshotKey = await createDemoProctorSnapshot();
  await prisma.proctorEvent.updateMany({
    where: {
      attemptId: { in: liveAttempts.map((a) => a.id) },
      severity: { in: [ProctorSeverity.HIGH, ProctorSeverity.CRITICAL] },
    },
    data: { evidenceUrl: demoSnapshotKey },
  });

  await prisma.recording.createMany({
    data: [
      { attemptId: liveAttempts[1].id, type: 'screen', url: 's3://invigil-demo/recordings/arjun-screen.webm', duration: 1240 },
      { attemptId: liveAttempts[2].id, type: 'camera', url: 's3://invigil-demo/recordings/fatima-camera.webm', duration: 980 },
    ],
  });

  await createSubmittedResult({
    sessionId: closedSession.id,
    candidate: candidateByEmail['priya@example.com'],
    questions: certQuestions,
    values: [1, true, 'Collect only necessary data, explain retention, and restrict access to reviewers.'],
    scores: [2, 2, 3.5],
    integrity: 98,
    submittedHoursAgo: 82,
    status: ResultStatus.PUBLISHED,
    certificateUrl: 'CERT-PRIYA-2026',
    percentile: 92,
    rank: 1,
  });
  await createSubmittedResult({
    sessionId: closedSession.id,
    candidate: candidateByEmail['arjun@example.com'],
    questions: certQuestions,
    values: [1, true, 'Keep data collection proportionate and remove sensitive records after the retention period.'],
    scores: [2, 2, 2.5],
    integrity: 91,
    submittedHoursAgo: 81,
    status: ResultStatus.PUBLISHED,
    certificateUrl: 'CERT-ARJUN-2026',
    percentile: 78,
    rank: 2,
  });
  await createSubmittedResult({
    sessionId: closedSession.id,
    candidate: candidateByEmail['fatima@example.com'],
    questions: certQuestions,
    values: [1, false, 'Minimal data reduces exposure if a vendor or reviewer account is compromised.'],
    scores: [2, 0, 3],
    integrity: 86,
    submittedHoursAgo: 80,
    status: ResultStatus.PUBLISHED,
    certificateUrl: null,
    percentile: 63,
    rank: 3,
  });
  await createSubmittedResult({
    sessionId: closedSession.id,
    candidate: candidateByEmail['daniel@example.com'],
    questions: certQuestions,
    values: [0, true, 'Data should be collected for clear assessment purposes and deleted on schedule.'],
    scores: [0, 2, 2],
    integrity: 77,
    submittedHoursAgo: 79,
    status: ResultStatus.WITHHELD,
  });

  const pendingAttempt = await createSubmittedResult({
    sessionId: liveSession.id,
    candidate: candidateByEmail['rohan@example.com'],
    questions: techQuestions,
    values: [
      0,
      [0, 1, 3],
      { code: 'function solution(input) { return input[0]; }', language: 'javascript' },
      { query: 'select product_id from order_items limit 3' },
      'I would acknowledge the incident, preserve evidence, notify the incident channel, and keep candidates informed.',
    ],
    scores: [1, 2, 1.5, 1, null],
    integrity: 89,
    submittedHoursAgo: 2,
    status: ResultStatus.PENDING,
  });
  const pendingResult = await prisma.result.findUnique({ where: { attemptId: pendingAttempt.id } });
  if (pendingResult) {
    await prisma.gradingTask.create({
      data: {
        resultId: pendingResult.id,
        questionId: techQuestions[4].id,
        status: 'pending',
        score: null,
        feedback: null,
        gradedAt: null,
        rubric: [
          { name: 'Clarity', maxPoints: 1 },
          { name: 'Incident process', maxPoints: 1 },
          { name: 'Candidate communication', maxPoints: 1 },
        ],
      },
    });
  }

  const anikaAttempt = await createSubmittedResult({
    sessionId: liveSession.id,
    candidate: candidateByEmail['anika@example.com'],
    questions: techQuestions,
    values: [0, [0, 1], { code: 'function solution(input) { return ""; }' }, { query: 'select 1' }, ''],
    scores: [1, 1, 0, 0, null],
    integrity: 58,
    submittedHoursAgo: 1,
    status: ResultStatus.PENDING,
  });
  const anikaResult = await prisma.result.findUnique({ where: { attemptId: anikaAttempt.id } });
  if (anikaResult) {
    await prisma.gradingTask.create({
      data: {
        resultId: anikaResult.id,
        questionId: techQuestions[4].id,
        status: 'pending',
        score: null,
        feedback: null,
        gradedAt: null,
        rubric: [
          { name: 'Completeness', maxPoints: 1 },
          { name: 'Technical judgment', maxPoints: 1 },
          { name: 'Communication', maxPoints: 1 },
        ],
      },
    });
  }

  await createEvent(pendingAttempt.id, 'paste', ProctorSeverity.HIGH, 'Paste attempt blocked', 'Paste was blocked in the coding editor.', 0.83);

  const [selfie, idDocument, room] = await Promise.all([
    createDemoImage('selfie'),
    createDemoImage('id-document'),
    createDemoImage('room-scan'),
  ]);

  await Promise.all([
    prisma.identityVerification.create({
      data: {
        userId: candidateByEmail['priya@example.com'].id,
        sessionId: liveSession.id,
        status: 'APPROVED',
        selfiePath: selfie,
        idDocumentPath: idDocument,
        reviewedById: invigilator.id,
        reviewedAt: minutesFromNow(-52),
      },
    }),
    prisma.identityVerification.create({
      data: {
        userId: candidateByEmail['arjun@example.com'].id,
        sessionId: liveSession.id,
        status: 'APPROVED',
        selfiePath: selfie,
        idDocumentPath: idDocument,
        reviewedById: invigilator.id,
        reviewedAt: minutesFromNow(-40),
      },
    }),
    ...(['rohan@example.com', 'sara@example.com', 'kabir@example.com'] as const).map((email) =>
      prisma.identityVerification.create({
        data: {
          userId: candidateByEmail[email].id,
          sessionId: liveSession.id,
          status: 'APPROVED',
          selfiePath: selfie,
          idDocumentPath: idDocument,
          reviewedById: invigilator.id,
          reviewedAt: minutesFromNow(-15),
        },
      }),
    ),
    prisma.identityVerification.create({
      data: {
        userId: candidateByEmail['ishaan@example.com'].id,
        sessionId: liveSession.id,
        status: 'PENDING',
        selfiePath: selfie,
        idDocumentPath: idDocument,
      },
    }),
    prisma.identityVerification.create({
      data: {
        userId: candidateByEmail['vikram@example.com'].id,
        sessionId: scheduledSession.id,
        status: 'REJECTED',
        selfiePath: selfie,
        idDocumentPath: idDocument,
        reviewedById: invigilator.id,
        reviewedAt: minutesFromNow(-120),
        rejectionReason: 'ID document is blurred. Candidate must upload again.',
      },
    }),
  ]);

  await prisma.environmentScan.createMany({
    data: [
      { userId: candidateByEmail['priya@example.com'].id, sessionId: liveSession.id, status: 'COMPLETED', frontPath: room, leftPath: room, rightPath: room, deskPath: room },
      { userId: candidateByEmail['arjun@example.com'].id, sessionId: liveSession.id, status: 'COMPLETED', frontPath: room, leftPath: room, rightPath: room, deskPath: room },
      { userId: candidateByEmail['fatima@example.com'].id, sessionId: liveSession.id, status: 'COMPLETED', frontPath: room, leftPath: room, rightPath: room, deskPath: room },
      ...(['rohan@example.com', 'sara@example.com', 'ishaan@example.com', 'kabir@example.com'] as const).map((email) => ({
        userId: candidateByEmail[email].id,
        sessionId: liveSession.id,
        status: 'COMPLETED' as const,
        frontPath: room,
        leftPath: room,
        rightPath: room,
        deskPath: room,
      })),
    ],
  });

  await prisma.notification.createMany({
    data: [
      { userId: admin.id, type: 'system', message: 'Demo workspace is populated with live sessions, candidates, results, and settings.', read: false },
      { userId: admin.id, type: 'proctor_alert', message: 'Critical alert: phone-like object detected for Daniel Osei.', read: false, meta: { sessionId: liveSession.id } },
      { userId: trainer.id, type: 'session_scheduled', message: `Session "${scheduledSession.title}" is scheduled for today.`, read: false, meta: { sessionId: scheduledSession.id } },
      { userId: invigilator.id, type: 'identity_review', message: '1 identity verification is pending review.', read: false },
      { userId: evaluator.id, type: 'grading_task', message: '2 submissions are waiting for manual grading.', read: false },
      { userId: invigilator.id, type: 'appeal_submitted', message: 'Daniel Osei submitted an appeal for a critical proctor alert.', read: false, meta: { eventId: phoneDetectedEvent.id } },
      { userId: candidateByEmail['priya@example.com'].id, type: 'result_published', message: 'Your Data Fundamentals Certification result is published.', read: false },
      { userId: candidateByEmail['arjun@example.com'].id, type: 'certificate_issued', message: 'Your certificate is ready for download.', read: false },
    ],
  });

  for (const user of [admin, trainer, invigilator, evaluator]) {
    await prisma.notificationPreference.createMany({
      data: [
        { userId: user.id, category: 'proctor_alerts', email: true, inApp: true },
        { userId: user.id, category: 'grading', email: user.role === Role.EVALUATOR, inApp: true },
        { userId: user.id, category: 'reports', email: true, inApp: true },
      ],
    });
  }

  const webhook = await prisma.webhook.create({
    data: {
      organizationId: org.id,
      url: 'https://example.com/webhooks/invigil',
      events: ['exam.submitted', 'result.published', 'proctor.alert'],
      secret: 'whsec_demo_123',
      active: true,
    },
  });
  await prisma.webhookDelivery.createMany({
    data: [
      { webhookId: webhook.id, event: 'exam.submitted', payload: { candidate: 'Rohan Verma' }, status: 'delivered', httpStatus: 200 },
      { webhookId: webhook.id, event: 'proctor.alert', payload: { candidate: 'Daniel Osei', severity: 'CRITICAL' }, status: 'retrying', httpStatus: 503 },
    ],
  });

  await prisma.auditLog.createMany({
    data: [
      { organizationId: org.id, actorId: admin.id, action: 'create', entity: 'Organization', entityId: org.id, detail: 'Demo workspace seeded', ipAddress: '127.0.0.1' },
      { organizationId: org.id, actorId: trainer.id, action: 'publish', entity: 'Assessment', entityId: technicalAssessment.id, detail: technicalAssessment.title },
      { organizationId: org.id, actorId: invigilator.id, action: 'identity.approved', entity: 'IdentityVerification', detail: 'Approved Priya Sharma' },
      { organizationId: org.id, actorId: evaluator.id, action: 'queue', entity: 'GradingTask', detail: 'Manual grading queue created' },
    ],
  });

  console.log('Seed complete - demo portal data is ready.');
  console.log('');
  console.log('Staff accounts (password: admin1234):');
  console.log('  admin@invigil.dev       SUPER_ADMIN');
  console.log('  trainer@invigil.dev     TRAINER');
  console.log('  invigilator@invigil.dev INVIGILATOR');
  console.log('  evaluator@invigil.dev   EVALUATOR');
  console.log('  observer@invigil.dev    OBSERVER');
  console.log('');
  console.log('Candidate accounts (password: Candidate@123):');
  candidateSpecs.forEach(([name, email]) => console.log(`  ${email.padEnd(22)} ${name}`));
  console.log('');
  console.log('Live session: Hiring Batch A - Live Morning Slot');
  console.log('  In exam now: priya, arjun, fatima (paused), daniel, meera');
  console.log('  Terminated: nadia (invigilator action demo — account inactive)');
  console.log('  Waiting room: sara (+15min), ishaan, kabir');
  console.log('  Fresh precheck: vikram@example.com (no precheck passed yet)');
  console.log('  Full flow demo: kabir@example.com (precheck → waiting → admit)');
  console.log('  Proctor appeal: daniel — phone_detected alert disputed');
  console.log('  Submitted (grading queue): rohan@example.com, anika@example.com');
  console.log('  Practice (no waiting room): Open Practice Window — meera@example.com');
}

async function createAttempt(
  sessionId: string,
  candidateId: string,
  status: AttemptStatus,
  integrityScore: number,
  startedMinutesAgo: number,
  endsAt: Date,
  proctorMessage?: string,
) {
  const startedAt = minutesFromNow(startedMinutesAgo);
  return prisma.attempt.create({
    data: {
      sessionId,
      candidateId,
      status,
      startedAt,
      endsAt,
      integrityScore,
      cheatingScore: 100 - integrityScore,
      identityVerified: true,
      environmentScanned: true,
      currentSection: status === AttemptStatus.PAUSED ? 1 : 0,
      proctorMessage,
      ipAddress: '103.22.140.45',
      deviceFingerprint: `demo-${candidateId.slice(0, 8)}`,
    },
  });
}

async function createEvent(
  attemptId: string,
  type: string,
  severity: ProctorSeverity,
  reason: string,
  detail: string,
  aiScore: number,
) {
  return prisma.proctorEvent.create({
    data: { attemptId, type, severity, reason, detail, aiScore, createdAt: minutesFromNow(-Math.round(aiScore * 60)) },
  });
}

async function createSubmittedResult(input: {
  sessionId: string;
  candidate: { id: string };
  questions: { id: string; points: number }[];
  values: unknown[];
  scores: (number | null)[];
  integrity: number;
  submittedHoursAgo: number;
  status: ResultStatus;
  certificateUrl?: string | null;
  percentile?: number;
  rank?: number;
}) {
  const startedAt = hoursFromNow(-input.submittedHoursAgo - 1);
  const submittedAt = hoursFromNow(-input.submittedHoursAgo);
  const attempt = await prisma.attempt.create({
    data: {
      sessionId: input.sessionId,
      candidateId: input.candidate.id,
      status: AttemptStatus.SUBMITTED,
      startedAt,
      endsAt: new Date(startedAt.getTime() + 60 * 60 * 1000),
      submittedAt,
      integrityScore: input.integrity,
      cheatingScore: 100 - input.integrity,
      identityVerified: true,
      environmentScanned: true,
      ipAddress: '122.161.52.18',
      deviceFingerprint: `submitted-${input.candidate.id.slice(0, 8)}`,
    },
  });

  for (const [index, question] of input.questions.entries()) {
    await prisma.answer.create({
      data: {
        attemptId: attempt.id,
        questionId: question.id,
        value: input.values[index] as object,
        score: input.scores[index],
        feedback: input.scores[index] == null ? null : 'Demo score generated for the portal walkthrough.',
        gradedAt: input.scores[index] == null ? null : submittedAt,
        savedAt: submittedAt,
      },
    });
  }

  const autoScore = input.scores.filter((score): score is number => typeof score === 'number').reduce((sum, score) => sum + score, 0);
  const maxScore = input.questions.reduce((sum, question) => sum + question.points, 0);
  const published = input.status === ResultStatus.PUBLISHED;

  await prisma.result.create({
    data: {
      attemptId: attempt.id,
      autoScore,
      manualScore: published ? 0 : null,
      totalScore: published || input.status === ResultStatus.WITHHELD ? autoScore : null,
      maxScore,
      percentile: input.percentile,
      rank: input.rank,
      status: input.status,
      publishedAt: published ? submittedAt : null,
      certificateUrl: input.certificateUrl ?? null,
    },
  });

  return attempt;
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
