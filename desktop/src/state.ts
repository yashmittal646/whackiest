/** What the main process sends to Mirror's windows. */
export interface State {
  score: number; doing: string; kind: string; covered: boolean; away: boolean; paused: boolean;
  /** When the current break ends (0 if none), and the minutes of break left today. */
  rest: { until: number; left: number };
  /** studyAll: this computer plus what your other devices reported today. */
  today: { screen: number; doom: number; study: number; waste: number; studyAll: number };
  hourly: number[];
  settings: { alerts: boolean; chromeCovered: boolean; atLogin: boolean; mini?: boolean; blunt?: boolean; voice?: string; limit?: number; setupSeen?: boolean };
  account: { email: string; lastSync: number; error: string } | null;
  others: string[];
  week: { all: boolean; days: number; wastePerDay: number; studyPerDay: number; screenPerDay: number; best?: { date: string; m: number }; worst?: { date: string; m: number }; under: number } | null;
  programs: { exe: string; min: number; kind: string; label: string; ruled: boolean }[];
  version: string;
  posture: { bases: import("@mirror/shared").Pose[]; last: (import("@mirror/shared").Reading & { at: number }) | null; error: string; hits: number; today: number; log: import("@mirror/shared").PostureNudge[] };
  update: string;
}
