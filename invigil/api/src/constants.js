// Shared product constants — single source of truth for types, severities, policies.

export const QUESTION_TYPES = ["mcq", "multi", "subjective", "coding", "video_response", "file_upload"];
export const PROCTORING_LEVELS = ["low", "medium", "high", "hybrid"];
export const PROCTOR_MODES = ["ai", "live", "hybrid"];
export const LANGUAGES = ["en", "hi", "es", "fr", "de", "ar", "zh", "ja"];

export const INCIDENT_CATALOG = {
  tab_switch:      { severity: "medium", label: "Left the exam tab" },
  window_blur:     { severity: "low",    label: "Exam window lost focus" },
  fullscreen_exit: { severity: "medium", label: "Exited full-screen mode" },
  copy:            { severity: "medium", label: "Copied text from the exam" },
  paste:           { severity: "high",   label: "Pasted text into an answer" },
  face_absent:     { severity: "high",   label: "No face detected in frame" },
  multi_face:      { severity: "high",   label: "More than one face in frame" },
  no_camera:       { severity: "high",   label: "Camera feed unavailable" },
  gaze_away:       { severity: "medium", label: "Gaze diverted from screen" },
  audio_anomaly:   { severity: "medium", label: "Unexpected audio detected" },
  vm_detected:     { severity: "high",   label: "Virtual machine environment detected" },
  screen_capture:  { severity: "high",   label: "Screen recording attempt detected" },
  identity_fail:   { severity: "high",   label: "Identity verification failed" },
  proctor_warn:    { severity: "medium", label: "Proctor warning issued" },
  proctor_pause:   { severity: "medium", label: "Exam paused by proctor" },
  proctor_terminate:{ severity: "high",  label: "Attempt terminated by proctor" }
};

export const SEVERITY_WEIGHTS = { low: 2, medium: 6, high: 15 };

export const REATTEMPT_POLICIES = ["none", "once", "unlimited"];
export const NOSHOW_POLICIES = ["forfeit", "reschedule_once", "auto_extend_24h"];
export const RELEASE_RULES = ["immediate", "reviewed", "moderated"];

export const ROLES = ["admin", "author", "proctor", "reviewer", "candidate"];
