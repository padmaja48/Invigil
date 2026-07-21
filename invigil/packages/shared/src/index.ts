export type Role =
  | 'SUPER_ADMIN'
  | 'TRAINER'
  | 'INVIGILATOR'
  | 'CANDIDATE'
  | 'EVALUATOR'
  | 'OBSERVER';

export type QuestionType =
  | 'MCQ'
  | 'MULTI_SELECT'
  | 'TRUE_FALSE'
  | 'FILL_BLANK'
  | 'ESSAY'
  | 'NUMERICAL'
  | 'CODING'
  | 'SQL'
  | 'MATCHING'
  | 'DRAG_DROP'
  | 'CASE_STUDY'
  | 'AUDIO'
  | 'VIDEO'
  | 'SIMULATION';

export const PROCTOR_EVENT_TYPES = [
  'tab_switch',
  'face_absent',
  'multi_face',
  'gaze_away',
  'paste',
  'audio_anomaly',
  'phone_detected',
  'fullscreen_exit',
] as const;

export type ProctorEventType = (typeof PROCTOR_EVENT_TYPES)[number];
