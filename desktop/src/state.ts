/** What the main process sends to Mirror's windows. */
export interface State {
  score: number; doing: string; kind: string; covered: boolean; away: boolean; paused: boolean;
  today: { screen: number; doom: number; study: number; waste: number };
  hourly: number[];
  settings: { alerts: boolean; chromeCovered: boolean; atLogin: boolean; mini?: boolean; blunt?: boolean; limit?: number; setupSeen?: boolean };
  account: { email: string; lastSync: number; error: string } | null;
  others: string[];
  week: { all: boolean; days: number; wastePerDay: number; studyPerDay: number; screenPerDay: number; best?: { date: string; m: number }; worst?: { date: string; m: number }; under: number } | null;
  programs: { exe: string; min: number; kind: string; label: string; ruled: boolean }[];
  version: string;
  update: string;
}
