"use client";
import { useRef } from "react";
import { Field } from "@/components/form-shell";
import { Input } from "@/components/ui/input";

/** "Prompt Engineering, for Devs!" -> "prompt-engineering-for-devs". */
export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

/** Title and web address for a new course: the address follows the title until the person edits it (bug B33). */
export function TitleSlugFields() {
  const slug = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  return (
    <>
      <Field name="title" label="Title" className="flex-1">
        <Input id="title" name="title" required minLength={3} maxLength={120} placeholder="Prompt engineering for developers"
          onChange={(e) => { if (!edited.current && slug.current) slug.current.value = slugify(e.target.value); }} />
      </Field>
      <Field name="slug" label="Web address" className="flex-1" hint="/courses/your-slug">
        <Input ref={slug} id="slug" name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} placeholder="prompt-engineering"
          onChange={(e) => { edited.current = e.target.value !== ""; }} />
      </Field>
    </>
  );
}
