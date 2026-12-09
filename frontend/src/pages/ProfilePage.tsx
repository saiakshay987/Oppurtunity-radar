import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Save, Sparkles, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ApiError, useProfile, useUpdateProfile } from "@/api/client";
import type { HackathonMode, OppType, Preferences, Profile } from "@/api/types";
import { OPP_TYPES } from "@/api/types";
import { LanguageBar } from "@/components/LanguageBar";
import { ResumeDropzone } from "@/components/ResumeDropzone";
import { ChipInput } from "@/components/ui/ChipInput";
import { Segmented } from "@/components/ui/Segmented";
import { ErrorState, PageHeader } from "@/components/ui/States";
import { Switch } from "@/components/ui/Switch";
import { rescoreToast } from "@/lib/rescore";
import { TYPE_LABEL_PLURAL, TYPE_STYLE } from "@/lib/meta";

const GH_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

function Card({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="glass rounded-2xl p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export default function ProfilePage() {
  const { data: profile, isError, error, refetch, isLoading } = useProfile();
  if (isError) return <ErrorState error={error} onRetry={() => void refetch()} title="Couldn't load your profile" />;
  if (isLoading || !profile)
    return (
      <div className="grid gap-5 lg:grid-cols-2" aria-busy="true" aria-label="Loading profile">
        <div className="skeleton h-80 rounded-2xl" />
        <div className="skeleton h-80 rounded-2xl" />
      </div>
    );
  // key on updated_at so the draft resets after a server-side change (e.g. a new resume)
  return <ProfileEditor key={profile.updated_at ?? "p"} profile={profile} />;
}

function ProfileEditor({ profile }: { profile: Profile }) {
  const qc = useQueryClient();
  const save = useUpdateProfile();
  const [prefs, setPrefs] = useState<Preferences>(profile.preferences);
  const [gh, setGh] = useState(profile.github_username ?? "");
  const [manual, setManual] = useState<string[]>(profile.manual_skills);

  const ghTrim = gh.trim().replace(/^@/, "");
  const ghError = ghTrim && !GH_RE.test(ghTrim) ? "Not a valid GitHub username" : null;
  const dirty = useMemo(
    () =>
      JSON.stringify(prefs) !== JSON.stringify(profile.preferences) ||
      ghTrim !== (profile.github_username ?? "") ||
      JSON.stringify(manual) !== JSON.stringify(profile.manual_skills),
    [prefs, profile, ghTrim, manual],
  );

  const patch = (p: Partial<Preferences>) => setPrefs((cur) => ({ ...cur, ...p }));
  const boosted = new Set(prefs.keywords);

  function toggleBoost(skill: string) {
    patch({ keywords: boosted.has(skill) ? prefs.keywords.filter((k) => k !== skill) : [...prefs.keywords, skill] });
  }

  function onSave() {
    if (ghError) return;
    save.mutate(
      {
        ...(ghTrim !== (profile.github_username ?? "") ? { github_username: ghTrim } : {}),
        ...(JSON.stringify(manual) !== JSON.stringify(profile.manual_skills) ? { skills: manual } : {}),
        preferences: { ...prefs, min_stipend: prefs.min_stipend?.trim() || null },
      },
      {
        onSuccess: () => {
          toast.success("Profile saved");
          rescoreToast(qc);
        },
        onError: (e) => toast.error("Couldn't save profile", { description: e instanceof ApiError ? e.detail : "Couldn't reach the backend. Is it running?" }),
      },
    );
  }

  function onDiscard() {
    setPrefs(profile.preferences);
    setGh(profile.github_username ?? "");
    setManual(profile.manual_skills);
  }

  const toggleType = (t: OppType) =>
    patch({ types: prefs.types.includes(t) ? prefs.types.filter((x) => x !== t) : [...prefs.types, t] });

  return (
    <div className="pb-20">
      <PageHeader title="Profile" subtitle="Your resume, GitHub and preferences drive every match score." />

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <Card title="Resume">
            <ResumeDropzone profile={profile} />
          </Card>

          <Card
            title="Detected skills"
            aside={<span className="tabular text-xs text-fg-subtle">{profile.skills.length} found</span>}
          >
            {profile.skills.length ? (
              <>
                <p className="mb-3 text-xs text-fg-muted">
                  Merged from your resume and GitHub. Tap a skill to <span className="text-fg">boost</span> it - boosted skills count extra
                  when ranking.
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {profile.skills.map((s) => {
                    const on = boosted.has(s);
                    return (
                      <li key={s}>
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleBoost(s)}
                          className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors ${on ? "border-hackathon/50 bg-hackathon/18 text-fg" : "border-line bg-white/4 text-fg-muted hover:text-fg"}`}
                        >
                          {on && <Sparkles className="size-3 text-hackathon" aria-hidden />}
                          {s}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="text-sm text-fg-muted">Upload a resume to detect your skills.</p>
            )}
            <div className="mt-4 border-t border-line pt-4">
              <ChipInput
                label="Skills you add yourself"
                value={manual}
                onChange={setManual}
                placeholder="e.g. rust, kubernetes"
                hint="Counted like detected skills when ranking. Removing a chip only affects skills you added."
              />
            </div>
          </Card>

          <Card title="GitHub">
            <label htmlFor="gh" className="mb-1.5 block text-xs font-medium text-fg-muted">
              Username
            </label>
            <div className="flex items-center rounded-xl border border-line bg-white/3 field-focus">
              <span className="pl-3 text-sm text-fg-subtle">github.com/</span>
              <input
                id="gh"
                value={gh}
                onChange={(e) => setGh(e.target.value)}
                spellCheck={false}
                autoComplete="off"
                placeholder="octocat"
                aria-invalid={!!ghError}
                aria-describedby={ghError ? "gh-err" : undefined}
                className="h-10 flex-1 bg-transparent px-1 text-sm placeholder:text-fg-subtle focus:outline-none"
              />
            </div>
            {ghError && (
              <p id="gh-err" role="alert" className="mt-1 text-xs text-deadline-urgent">
                {ghError}
              </p>
            )}
            <div className="mt-4">
              <h3 className="mb-2 text-xs font-medium tracking-wide text-fg-muted uppercase">Top languages</h3>
              {ghTrim !== (profile.github_username ?? "") && (
                <p className="mb-2 text-xs text-deadline-soon">Save to sync languages for @{ghTrim || "…"}.</p>
              )}
              <LanguageBar languages={profile.github_languages} weights={profile.github?.languages} />
              {profile.github_topics.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="GitHub topics">
                  {profile.github_topics.map((t) => (
                    <li key={t} className="rounded-full border border-line bg-white/4 px-2.5 py-0.5 text-xs text-fg-muted">
                      #{t}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <Card title="Preferences">
          <div className="space-y-5">
            <ChipInput label="Roles you want" value={prefs.roles} onChange={(roles) => patch({ roles })} normalize={(s) => s.trim()} placeholder="e.g. ML engineer intern" />

            <fieldset>
              <legend className="mb-1.5 text-xs font-medium text-fg-muted">Opportunity types</legend>
              <div className="flex flex-wrap gap-1.5">
                {OPP_TYPES.map((t) => {
                  const on = prefs.types.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleType(t)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${on ? `${TYPE_STYLE[t].border} ${TYPE_STYLE[t].bg} ${TYPE_STYLE[t].text}` : "border-line bg-white/3 text-fg-muted hover:text-fg"}`}
                    >
                      <span className={`size-1.5 rounded-full ${TYPE_STYLE[t].dot}`} aria-hidden />
                      {TYPE_LABEL_PLURAL[t]}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-fg-subtle">None selected means all types.</p>
            </fieldset>

            <ChipInput
              label="Countries you can work / attend in"
              value={prefs.countries}
              onChange={(countries) => patch({ countries })}
              normalize={(s) => s.trim().toUpperCase()}
              validate={(s) => (/^[A-Z]{2}$/.test(s) || s === "GLOBAL" ? null : "Use 2-letter ISO codes like IN, US - or GLOBAL")}
              placeholder="IN, US…"
            />
            <ChipInput label="Preferred cities" value={prefs.locations} onChange={(locations) => patch({ locations })} normalize={(s) => s.trim()} placeholder="Bengaluru…" />

            <div className="flex flex-wrap gap-2">
              <Switch checked={prefs.remote_ok} onChange={(remote_ok) => patch({ remote_ok, remote_only: remote_ok ? prefs.remote_only : false })} label="Open to remote" />
              <Switch checked={prefs.remote_only} onChange={(remote_only) => patch({ remote_only, remote_ok: remote_only ? true : prefs.remote_ok })} label="Remote only" />
            </div>

            <ChipInput label="Boost keywords" value={prefs.keywords} onChange={(keywords) => patch({ keywords })} hint="Matches containing these rank higher." />
            <ChipInput label="Exclude keywords" value={prefs.exclude_keywords} onChange={(exclude_keywords) => patch({ exclude_keywords })} hint="Matches containing these rank lower." />

            <div>
              <span className="mb-1.5 block text-xs font-medium text-fg-muted">Hackathons</span>
              <Segmented<HackathonMode>
                label="Hackathon format"
                value={prefs.hackathon_mode}
                onChange={(hackathon_mode) => patch({ hackathon_mode })}
                options={[
                  { value: "both", label: "Online & in-person" },
                  { value: "online", label: "Online" },
                  { value: "offline", label: "In-person" },
                ]}
              />
            </div>

            <div>
              <label htmlFor="stipend" className="mb-1.5 block text-xs font-medium text-fg-muted">
                Minimum stipend
              </label>
              <input
                id="stipend"
                value={prefs.min_stipend ?? ""}
                onChange={(e) => patch({ min_stipend: e.target.value })}
                placeholder="e.g. ₹20,000/month"
                maxLength={60}
                className="h-10 w-full max-w-xs rounded-xl border border-line bg-white/3 px-3 text-sm placeholder:text-fg-subtle field-focus focus:outline-none"
              />
              <p className="mt-1 text-xs text-fg-subtle">Internships and jobs paying less rank lower. Leave empty to ignore.</p>
            </div>

            <div>
              <label htmlFor="grad" className="mb-1.5 block text-xs font-medium text-fg-muted">
                Graduation year
              </label>
              <input
                id="grad"
                type="number"
                inputMode="numeric"
                min={2000}
                max={2100}
                value={prefs.graduation_year ?? ""}
                onChange={(e) => patch({ graduation_year: e.target.value ? Number(e.target.value) : null })}
                className="tabular h-10 w-32 rounded-xl border border-line bg-white/3 px-3 text-sm field-focus focus:outline-none"
              />
            </div>
          </div>
        </Card>
      </div>

      {/* unsaved-changes bar */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[4.5rem] z-30 flex justify-center px-3 md:bottom-6 md:pl-16">
        <AnimatePresence>
          {dirty && (
            <motion.div
              initial={{ y: 80, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 80, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              className="glass-strong pointer-events-auto flex w-full max-w-xl items-center gap-3 rounded-2xl px-4 py-3 shadow-2xl"
              role="region"
              aria-label="Unsaved changes"
            >
              <p className="flex-1 text-sm text-fg-muted">You have unsaved changes</p>
              <button
                onClick={onDiscard}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-fg-muted hover:bg-white/8 hover:text-fg"
              >
                <Undo2 className="size-4" aria-hidden /> Discard
              </button>
              <button
                onClick={onSave}
                disabled={save.isPending || !!ghError}
                className="bg-accent-gradient inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
              >
                <Save className="size-4" aria-hidden /> {save.isPending ? "Saving…" : "Save & rescore"}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
