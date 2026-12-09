// Mirror of shared/contract.md (read-only contract). Datetimes are ISO strings "YYYY-MM-DDTHH:MM:SSZ".

export type ISODateTime = string;

export const OPP_TYPES = ["hackathon", "internship", "job", "event"] as const;
export type OppType = (typeof OPP_TYPES)[number];

export const DEADLINE_SOURCES = ["explicit", "inferred", "none"] as const;
export type DeadlineSource = (typeof DEADLINE_SOURCES)[number];

export const STATUSES = ["new", "saved", "applied", "oa", "interview", "offer", "rejected", "hidden"] as const;
export type Status = (typeof STATUSES)[number];

export const SORT_KEYS = ["score", "deadline", "posted"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export type RunStatus = "queued" | "running" | "done" | "failed";
export type SourceRunStatus = "pending" | "running" | "ok" | "error" | "skipped";

export interface Contact {
  email: string | null;
  website: string | null;
  linkedin: string | null;
  person: string | null;
}

export interface Opportunity {
  id: string;
  source: string;
  type: OppType;
  title: string;
  org: string;
  org_logo: string | null;
  url: string;
  contact: Contact | null;
  description: string;
  location: string | null;
  is_remote: boolean;
  countries: string[];
  compensation: string | null;
  tags: string[];
  posted_at: ISODateTime | null;
  deadline: ISODateTime | null;
  deadline_source: DeadlineSource;
  starts_at: ISODateTime | null;
  ends_at: ISODateTime | null;
  eligibility: string | null;
  fetched_at: ISODateTime;
}

export interface Match {
  score: number; // 0-100 int
  reasons: string[]; // max 4
  missing_skills: string[]; // max 5
  llm_summary: string | null;
}

export interface UserState {
  status: Status;
  notes: string;
  updated_at: ISODateTime | null;
}

export interface OpportunityWithMatch extends Opportunity {
  match: Match;
  state: UserState;
}

export interface OpportunityList {
  items: OpportunityWithMatch[];
  total: number;
}

export interface OpportunityQuery {
  type?: OppType[];
  q?: string;
  remote?: boolean;
  country?: string;
  min_score?: number;
  status?: Status[]; // default (omitted) = all except hidden
  due_within_days?: number;
  include_expired?: boolean;
  sort?: SortKey;
  limit?: number; // 1-200, default 50
  offset?: number;
}

export interface StateUpdate {
  status?: Status;
  notes?: string;
}

export interface Preferences {
  roles: string[];
  types: OppType[];
  countries: string[];
  locations: string[];
  remote_ok: boolean;
  remote_only: boolean;
  keywords: string[];
  exclude_keywords: string[];
  graduation_year: number | null;
  min_stipend: string | null;
  hackathon_mode: HackathonMode;
}

export type HackathonMode = "online" | "offline" | "both";
export const HACKATHON_MODES: readonly HackathonMode[] = ["online", "offline", "both"];

export interface LanguageWeight {
  name: string; // same slug as in github_languages
  weight: number; // 0-1 share of the listed languages' code bytes
}

export interface Profile {
  github_username: string | null;
  resume_filename: string | null;
  resume_uploaded_at: ISODateTime | null;
  resume_text_preview: string | null;
  skills: string[]; // resume + GitHub + manual
  manual_skills: string[]; // user-added subset, edited via ProfileUpdate.skills
  github_languages: string[];
  github_topics: string[];
  github: { languages: LanguageWeight[] } | null;
  preferences: Preferences;
  updated_at: ISODateTime | null;
}

export interface ProfileUpdate {
  github_username?: string;
  skills?: string[]; // replaces the manual skill list
  preferences?: Partial<Preferences>;
}

export interface Stats {
  total: number;
  by_type: Record<OppType, number>;
  by_status: Record<Status, number>;
  due_this_week: number;
  new_since_last_visit: number;
  last_refresh_at: ISODateTime | null;
}

export interface SourceStatus {
  key: string;
  name: string;
  type: OppType | "mixed";
  enabled: boolean;
  last_run: ISODateTime | null;
  last_count: number;
  last_error: string | null;
  partial_errors: Record<string, string>; // boards that failed although the collector succeeded
}

export interface SourceList {
  items: SourceStatus[];
}

export interface SourceRunResult {
  status: SourceRunStatus;
  count: number;
  new: number;
  error: string | null;
  partial_errors: Record<string, string>;
}

export interface RefreshRun {
  run_id: string;
  status: RunStatus;
  started_at: ISODateTime | null;
  finished_at: ISODateTime | null;
  per_source: Record<string, SourceRunResult>;
  new_count: number;
}

export interface RefreshStarted {
  run_id: string;
}

export interface Health {
  status: "ok";
  version: string;
  mock: boolean;
}

export interface ApiErrorBody {
  detail: string;
  run_id?: string | null; // 409 from POST /refresh: the run in progress
}
