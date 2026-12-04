export type Role = "functional" | "technical";
/** Test actually assignable to an attempt: the participant's role, or "angular"
 *  for those accessing via the dedicated /angular link (independent of role). */
export type TestCode = "functional" | "technical" | "angular";
export type AttemptStatus = "not_started" | "in_progress" | "completed";

export const ROLE_LABEL: Record<Role, string> = {
  functional: "Functional",
  technical: "Technical",
};

export const TEST_LABEL: Record<TestCode, string> = {
  functional: "Functional",
  technical: "Technical",
  angular: "Angular",
};

export const STATUS_LABEL: Record<AttemptStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
};

export interface Participant {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  active: boolean;
  /** Accommodation: overrides the test's standard duration for this person only. */
  duration_override_minutes: number | null;
  /** Test for the current session: = role, unless logged in via the /angular link. */
  testCode: TestCode;
}

export interface TestVersion {
  id: string;
  test_id: string;
  version_number: number;
  status: "draft" | "published" | "archived";
  title: string;
  duration_minutes: number;
  points_correct: number;
  penalty_wrong: number;
}

export interface Attempt {
  id: string;
  participant_id: string;
  test_code: TestCode;
  test_version_id: string;
  status: "in_progress" | "completed";
  question_order: string[];
  started_at: string;
  expires_at: string;
  completed_at: string | null;
  finalized_by: "participant" | "timeout" | null;
  correct_count: number | null;
  wrong_count: number | null;
  blank_count: number | null;
  penalty: number | null;
  total_score: number | null;
  flagged: boolean;
}

/* ---- Payload delle API partecipante (mai con dati di correttezza) ---- */

export interface TestInfo {
  title: string;
  totalQuestions: number;
  durationMinutes: number;
  pointsCorrect: number;
  penaltyWrong: number;
}

export type AttemptStateResponse =
  | { status: "not_started"; name: string; test: TestInfo }
  | {
      status: "in_progress";
      name: string;
      test: TestInfo;
      expiresAt: string;
      serverNow: string;
      answered: boolean[];
    }
  | {
      status: "completed";
      name: string;
      test: Pick<TestInfo, "title">;
      totalScore: number;
      finalizedBy: "participant" | "timeout" | null;
    };

export interface QuestionResponse {
  index: number;
  total: number;
  questionId: string;
  section: string | null;
  text: string;
  options: { id: string; text: string }[];
  selectedOptionId: string | null;
  note: string;
}
