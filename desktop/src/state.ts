/** What the main process sends to Mirror's windows. */
export interface State {
  score: number; doing: string; kind: string; covered: boolean; away: boolean; paused: boolean;
  today: { screen: number; doom: number; study: number; waste: number };
  hourly: number[];
  settings: { alerts: boolean; chromeCovered: boolean; atLogin: boolean; mini?: boolean; blunt?: boolean };
  account: { email: string; lastSync: number; error: string } | null;
  others: string[];
}
