/** What the main process sends to Mirror's windows. */
export interface State {
  score: number; doing: string; kind: string; covered: boolean; away: boolean; paused: boolean;
  /** When the current break ends (0 if none), and the minutes of break left today. */
  rest: { until: number; left: number };
  /** studyAll: this computer plus what your other devices reported today. */
  today: { screen: number; doom: number; study: number; waste: number; studyAll: number };
  hourly: number[];
  /** This computer, by clock hour. */
  band: { study: number[]; waste: number[] };
  wasters: { label: string; min: number }[];
  nudges: { shown: number; back: number };
  /** Studying off-screen: the session to show (null: none), and minutes credited today and yesterday on this computer. */
  off: { st: { running: boolean; min: number; words: string; auto: boolean } | null; today: number; yesterday: number };
  settings: { alerts: boolean; chromeCovered: boolean; atLogin: boolean; mini?: boolean; blunt?: boolean; voice?: string; limit?: number; setupSeen?: boolean; tourSeen?: boolean; offCam?: string; lockAfterBreak?: boolean };
  account: { email: string; lastSync: number; error: string } | null;
  others: string[];
  week: { all: boolean; days: number; wastePerDay: number; studyPerDay: number; screenPerDay: number; best?: { date: string; m: number }; worst?: { date: string; m: number }; under: number;
    bars: { date: string; study: number; waste: number; known: boolean }[]; vsWaste: number | null; vsStudy: number | null; streak: number;
    worstHours: { worst: number; worstMin: number; best: number; bestMin: number } | null; nudgesToday: { shown: number; back: number } | null } | null;
  programs: { exe: string; min: number; kind: string; label: string; ruled: boolean }[];
  version: string;
  posture: { bases: import("@mirror/shared").Pose[]; last: (import("@mirror/shared").Reading & { at: number }) | null; error: string; hits: number; today: number; sure: number[] | null; slouch: number[] | null; log: import("@mirror/shared").PostureNudge[] };
  update: string;
}
