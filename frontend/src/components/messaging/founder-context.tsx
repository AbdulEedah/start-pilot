import { Gauge, MapPin, Rocket, Target, Users } from "lucide-react"
import type { FounderContext } from "@/lib/api/messaging"

function Field({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null
  return (
    <div>
      <dt className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="text-sm mt-0.5 whitespace-pre-wrap break-words">{value}</dd>
    </div>
  )
}

const TEAM_LABELS: Record<string, string> = {
  solo: "Solo founder",
  cofounder: "Co-founder(s)",
  small_team: "Small team (3-5)",
  medium_team: "Medium team (6-10)",
  large_team: "Large team (10+)",
}

const TIME_LABELS: Record<string, string> = {
  full: "Full-time",
  part: "Part-time (20-40 hrs)",
  weekend: "Weekends only",
  evening: "Evenings after work",
}

/**
 * What a mentor sees about the founder they are talking to.
 * Contact details are intentionally not part of this payload.
 */
export function FounderContextPanel({ founder }: { founder: FounderContext }) {
  const location = [founder.city, founder.state, founder.country].filter(Boolean).join(", ")
  const hasProfile = Boolean(founder.startup_name || founder.problem || founder.elevator_pitch)

  return (
    <div className="p-5 space-y-5">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-primary">Founder</p>
        <h3 className="font-heading font-bold text-lg leading-tight">{founder.name}</h3>
        {founder.startup_name && (
          <p className="text-sm text-muted-foreground flex items-center gap-1.5 mt-1">
            <Rocket className="w-3.5 h-3.5" /> {founder.startup_name}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {founder.sector && (
          <span className="px-2.5 py-1 rounded-full bg-primary/10 text-primary font-semibold capitalize">
            {founder.sector}
          </span>
        )}
        {founder.stage && (
          <span className="px-2.5 py-1 rounded-full bg-muted font-semibold capitalize">{founder.stage}</span>
        )}
        {founder.validation_score !== null && (
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
            <Gauge className="w-3 h-3" /> Viability {founder.validation_score}/100
          </span>
        )}
      </div>

      {!hasProfile ? (
        <p className="text-sm text-muted-foreground">
          This founder has not filled in their startup profile yet.
        </p>
      ) : (
        <dl className="space-y-4">
          <Field label="Elevator pitch" value={founder.elevator_pitch} />
          <Field label="Problem" value={founder.problem} />
          <Field label="Solution" value={founder.solution} />
          <Field label="Target audience" value={founder.target_audience} />
        </dl>
      )}

      <div className="space-y-3 pt-4 border-t text-sm">
        {location && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <MapPin className="w-4 h-4 shrink-0" /> {location}
          </p>
        )}
        {founder.team_status && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Users className="w-4 h-4 shrink-0" /> {TEAM_LABELS[founder.team_status] ?? founder.team_status}
          </p>
        )}
        {founder.time_commitment && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Target className="w-4 h-4 shrink-0" /> {TIME_LABELS[founder.time_commitment] ?? founder.time_commitment}
          </p>
        )}
      </div>

      {founder.key_skills.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Key skills</p>
          <div className="flex flex-wrap gap-1.5">
            {founder.key_skills.map((skill) => (
              <span key={skill} className="px-2 py-0.5 rounded-full bg-muted text-xs">
                {skill}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
