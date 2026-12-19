export type Platform = "FACEIT" | "Gamers Club" | "Matchmaking" | "ESEA";

/**
 * Stable internal Player DNA identifiers. NEVER localise these values — the
 * user-facing name comes from i18n (`dna.dim.<slug>`).
 */
export type DnaDimension =
  | "aim"
  | "dueling"
  | "survivability"
  | "positioning"
  | "utility"
  | "decision_making"
  | "teamplay"
  | "economy"
  | "clutch"
  | "consistency";

export interface DnaPoint {
  dimension: DnaDimension;
  value: number;
  average: number;
}

export interface ProScore {
  value: number;
  max: number;
  deltaSinceFirstAnalysis: number;
  tier: string;
  percentile: number;
}

export interface Metric {
  key: string;
  label: string;
  value: string;
  delta?: number;
  unit?: string;
  hint?: string;
}

export interface TimeSeriesPoint {
  label: string;
  [series: string]: string | number;
}

export interface MapPerformance {
  map: string;
  matches: number;
  /** null/undefined = no data. Never coerce absence into 0. */
  winRate: number | null;
  rating: number | null;
  adr: number | null;
  /** Date the matches were played, when known — drives the historical pool. */
  matchDate?: string | null;
}

export interface SideSplit {
  metric: string;
  ct: number;
  t: number;
}

export interface MatchRow {
  id: string;
  date: string;
  platform: Platform;
  map: string;
  result: "V" | "D" | "E";
  score: string;
  kills: number;
  deaths: number;
  adr: number;
  kast: number;
  rating: number;
}

export type Priority = "Crítica" | "Alta" | "Média";

export interface Bottleneck {
  id: string;
  area: DnaDimension;
  priority: Priority;
  impact: string;
  confidence: number;
  explanation: string;
}

export interface Strength {
  id: string;
  area: DnaDimension;
  summary: string;
  percentile: number;
}

export interface TrainingTask {
  title: string;
  detail: string;
  frequency: string;
}

export interface TrainingPlan {
  horizon: 30 | 60 | 90;
  title: string;
  goal: string;
  focus: string[];
  progress: number;
  tasks: TrainingTask[];
}

export interface CoachMessage {
  id: string;
  role: "coach" | "player";
  content: string;
  time: string;
}

export interface PlayerProfile {
  name: string;
  email: string;
  country: string;
  platform: Platform;
  level: string;
  goal: string;
  role: string;
  experience: string;
  preferences: { emailReports: boolean; weeklyPlan: boolean; publicProfile: boolean };
}

/** Skill areas double as the join key between diagnosis and course lessons. */
export type SkillArea = DnaDimension;

/**
 * CS2 INSIGHTS course lesson. Shape is prepared for the future automatic link
 * (detected problem -> skill -> lesson -> "Watch lesson").
 */
export interface CourseLesson {
  lessonId: string;
  title: string;
  description: string;
  module: string;
  lessonUrl: string | null;
  /** Locale the lesson is recorded in. */
  locale: string;
  relatedSkills: SkillArea[];
  /** Training horizons the lesson is recommended for. */
  recommendedFor: TrainingHorizon[];
  duration?: string;
  /** True while the URL is a placeholder (DEMO_DATA). */
  isDemoLink?: boolean;
}

export type TrainingHorizon = 30 | 60 | 90;

/** Measurable target attached to a training plan. */
export interface TrainingTarget {
  metric: string;
  current: string;
  target: string;
}
