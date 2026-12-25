"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import { VIDEO_FORMATS, type Project, type VideoFormat } from "@/lib/types";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";

interface FormState {
  name: string;
  description: string;
  niche: string;
  format: VideoFormat;
  targetDate: string;
}

const empty: FormState = { name: "", description: "", niche: "", format: "long-form", targetDate: "" };

/**
 * Create a project (no `project` prop) or edit an existing one's details.
 * Rendered with a `key` by callers so the form re-initialises per open.
 */
export function ProjectFormDialog({ open, onClose, project, initialDate }: { open: boolean; onClose: () => void; project?: Project; initialDate?: string }) {
  const router = useRouter();
  const create = useProjects((s) => s.create);
  const update = useProjects((s) => s.update);
  const [form, setForm] = useState<FormState>(() =>
    project
      ? { name: project.name, description: project.description, niche: project.niche, format: project.format, targetDate: project.targetDate ?? "" }
      : { ...empty, targetDate: initialDate ?? "" },
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setError("Give the project a name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (project) {
        await update(project.id, { name: form.name.trim(), description: form.description.trim(), niche: form.niche.trim(), format: form.format, targetDate: form.targetDate || null });
        toast({ tone: "success", title: "Project updated" });
        onClose();
      } else {
        const p = await create({ ...form, targetDate: form.targetDate || null });
        toast({ tone: "success", title: "Project created", description: p.name });
        onClose();
        setForm(empty);
        router.push(`/projects/${p.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the project.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={project ? "Project details" : "New project"}
      description={project ? undefined : "Each video gets its own workspace for script, scenes, media and exports."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="project-form" loading={saving}>
            {project ? "Save changes" : "Create project"}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="pf-name">
          <Input id="pf-name" data-autofocus value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. The lost cities of the Amazon" maxLength={120} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Format" htmlFor="pf-format">
            <Select id="pf-format" value={form.format} onChange={(e) => set("format", e.target.value as VideoFormat)}>
              {VIDEO_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>{f.label} · {f.aspect}</option>
              ))}
            </Select>
          </Field>
          <Field label="Target publish date" htmlFor="pf-date" hint="Shows on the Content Calendar.">
            <Input id="pf-date" type="date" value={form.targetDate} onChange={(e) => set("targetDate", e.target.value)} />
          </Field>
        </div>
        <Field label="Niche" htmlFor="pf-niche">
          <Input id="pf-niche" value={form.niche} onChange={(e) => set("niche", e.target.value)} placeholder="e.g. History, personal finance, science" maxLength={80} />
        </Field>
        <Field label="Description" htmlFor="pf-desc">
          <Textarea id="pf-desc" value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="What is this video about, and who is it for?" maxLength={2000} />
        </Field>
        {error && <p role="alert" className="text-[13px] text-rose-400">{error}</p>}
      </form>
    </Dialog>
  );
}
