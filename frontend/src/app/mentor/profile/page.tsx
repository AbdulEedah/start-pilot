"use client"

import { useEffect, useState } from "react"
import { Loader2, Lock } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { apiErrorMessage, mentorPortalApi, type MentorProfile } from "@/lib/api/messaging"

interface FormState {
  title: string
  company: string
  avatar: string
  bio: string
  background_story: string
  experience_years: string
  expertise: string
  linkedin_url: string
  calendly_url: string
  phone: string
}

function toForm(profile: MentorProfile): FormState {
  return {
    title: profile.title,
    company: profile.company,
    avatar: profile.avatar,
    bio: profile.bio,
    background_story: profile.background_story,
    experience_years: profile.experience_years,
    expertise: profile.expertise.join(", "),
    linkedin_url: profile.linkedin_url,
    calendly_url: profile.calendly_url,
    phone: profile.phone,
  }
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export default function MentorProfilePage() {
  const [profile, setProfile] = useState<MentorProfile | null>(null)
  const [form, setForm] = useState<FormState | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    mentorPortalApi
      .getProfile()
      .then((p) => {
        setProfile(p)
        setForm(toForm(p))
      })
      .catch((e) => setError(apiErrorMessage(e, "Could not load your profile.")))
  }, [])

  if (error) {
    return <div className="flex-1 flex items-center justify-center p-8 text-sm text-muted-foreground">{error}</div>
  }
  if (!profile || !form) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    )
  }

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((prev) => (prev ? { ...prev, [key]: e.target.value } : prev))

  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(profile))

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const updated = await mentorPortalApi.updateProfile({
        ...form,
        expertise: form.expertise,
      })
      setProfile(updated)
      setForm(toForm(updated))
      toast.success("Profile saved. Founders will see the changes right away.")
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not save your profile."))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <form onSubmit={save} className="max-w-3xl mx-auto p-4 md:p-8 space-y-8">
        <div>
          <h1 className="font-heading text-2xl md:text-3xl font-bold">My profile</h1>
          <p className="text-muted-foreground mt-1">This is what founders see in the mentor directory.</p>
        </div>

        <div className="rounded-2xl border bg-muted/30 p-4 flex gap-3 text-sm">
          <Lock className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">
            <strong className="text-foreground">{profile.name}</strong> · {profile.sector} sector · rated{" "}
            {profile.rating.toFixed(1)}. Your name, sector, rating and visibility are managed by the Start Pilot
            team. Contact an administrator to change them.
          </p>
        </div>

        <section className="rounded-2xl border bg-card p-5 md:p-6 space-y-5">
          <h2 className="font-semibold">Professional details</h2>
          <div className="grid sm:grid-cols-2 gap-5">
            <Field id="title" label="Title">
              <Input id="title" value={form.title} onChange={set("title")} required maxLength={200} />
            </Field>
            <Field id="company" label="Company or fund">
              <Input id="company" value={form.company} onChange={set("company")} maxLength={200} />
            </Field>
            <Field id="experience_years" label="Experience">
              <Input
                id="experience_years"
                value={form.experience_years}
                onChange={set("experience_years")}
                placeholder="15+ years, 2 exits"
                maxLength={50}
              />
            </Field>
            <Field id="avatar" label="Photo URL">
              <Input id="avatar" type="url" value={form.avatar} onChange={set("avatar")} placeholder="https://" />
            </Field>
          </div>
          <Field id="expertise" label="Expertise" hint="Comma-separated, up to 15 tags. Example: Seed fundraising, Go-to-market">
            <Input id="expertise" value={form.expertise} onChange={set("expertise")} />
          </Field>
          <Field id="bio" label="Short bio">
            <Textarea id="bio" value={form.bio} onChange={set("bio")} rows={3} required />
          </Field>
          <Field id="background_story" label="Career story" hint="Shown when a founder opens your full background.">
            <Textarea id="background_story" value={form.background_story} onChange={set("background_story")} rows={6} />
          </Field>
        </section>

        <section className="rounded-2xl border bg-card p-5 md:p-6 space-y-5">
          <h2 className="font-semibold">Links</h2>
          <div className="grid sm:grid-cols-2 gap-5">
            <Field id="linkedin_url" label="LinkedIn">
              <Input id="linkedin_url" type="url" value={form.linkedin_url} onChange={set("linkedin_url")} placeholder="https://linkedin.com/in/..." />
            </Field>
            <Field id="calendly_url" label="Booking link">
              <Input id="calendly_url" type="url" value={form.calendly_url} onChange={set("calendly_url")} placeholder="https://calendly.com/..." />
            </Field>
            <Field id="phone" label="Phone or WhatsApp" hint="Optional. Shown to founders in the directory.">
              <Input id="phone" value={form.phone} onChange={set("phone")} maxLength={50} />
            </Field>
          </div>
        </section>

        <div className="flex items-center justify-end gap-3 sticky bottom-0 py-4 bg-background/90 backdrop-blur border-t -mx-4 px-4 md:mx-0 md:px-0 md:border-0 md:bg-transparent">
          <Button type="button" variant="ghost" disabled={!dirty || saving} onClick={() => setForm(toForm(profile))}>
            Discard changes
          </Button>
          <Button type="submit" disabled={!dirty || saving} className="rounded-full px-6">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Save profile
          </Button>
        </div>
      </form>
    </div>
  )
}
