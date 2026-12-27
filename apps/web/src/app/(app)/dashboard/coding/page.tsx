import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Award, ExternalLink, Timer } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { LocalTime } from "@/components/form-shell";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { requireUser } from "@/lib/auth/dal";
import type { CodingProfile, SiteStats } from "@/lib/database.types";
import { PROBLEMS, PROFILE_URL, SITES, isProblem } from "@/lib/practice/problems";
import { getCodingProfile, profileIsStale } from "@/lib/practice/profile";
import { createClient } from "@/lib/supabase/server";
import { deleteCodingProfile } from "./actions";
import { CodingProfileForm, UpdateTotals } from "./profile-form";

export const metadata: Metadata = { title: "Coding profile" };

const number = new Intl.NumberFormat("en-IN");
const POINTS = { codeforces: "rating", codewars: "honor" } as const;

function Totals({ site, stats }: { site: "codeforces" | "codewars"; stats: SiteStats | undefined }) {
  if (!stats) return <p className="text-sm text-muted-foreground">Not read yet.</p>;
  if (stats.state === "not_found") return <p className="text-sm text-destructive">{SITES[site].name} has no user with this name. Check the spelling.</p>;
  if (!stats.checked_at) return <p className="text-sm text-muted-foreground">{SITES[site].name} didn&apos;t answer. We&apos;ll try again later.</p>;
  return (
    <>
      <p className="text-2xl font-semibold tabular-nums">{number.format(stats.solved ?? 0)} <span className="text-sm font-normal text-muted-foreground">solved</span></p>
      <p className="text-sm text-muted-foreground">
        {[stats.rank, stats.points != null && `${number.format(stats.points)} ${POINTS[site]}`].filter(Boolean).join(" · ") || "No rank yet"}
      </p>
      <p className="text-xs text-muted-foreground">
        {stats.state === "unavailable" ? "The site didn't answer last time. These are from " : "Read "}<LocalTime iso={stats.checked_at} />
      </p>
    </>
  );
}

function Accounts({ profile }: { profile: CodingProfile }) {
  const sites = (["codeforces", "codewars", "hackerrank", "leetcode"] as const).filter((s) => profile[s]);
  if (!sites.length && !profile.certificates.length) return null;
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Your accounts</h2>
        {(profile.codeforces || profile.codewars) && <UpdateTotals stale={profileIsStale(profile)} />}
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {sites.map((s) => (
          <li key={s} className="flex flex-col gap-2 rounded-xl border border-border p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{SITES[s].name}</span>
              <a href={PROFILE_URL[s](profile[s]!)} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1 text-sm text-primary hover:underline">
                <span className="truncate">{profile[s]}</span> <ExternalLink className="size-3.5 shrink-0" aria-label="opens in a new tab" />
              </a>
            </div>
            {s === "codeforces" || s === "codewars"
              ? <Totals site={s} stats={profile.stats[s]} />
              : <p className="text-sm text-muted-foreground">{SITES[s].name} doesn&apos;t let other sites read totals, so tick problems off yourself.</p>}
          </li>
        ))}
      </ul>
      {profile.certificates.length > 0 && (
        <ul className="flex flex-col gap-2">
          {profile.certificates.map((c) => (
            <li key={c}>
              <a href={c} target="_blank" rel="noopener noreferrer" className="flex w-fit items-center gap-2 text-sm text-primary hover:underline">
                <Award className="size-4" /> HackerRank certificate {c.split("/").at(-1)}
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Added by you. We can&apos;t check who owns an outside account, so none of this counts toward a course or an academy certificate.</p>
    </section>
  );
}

export default async function CodingProfilePage() {
  await requireUser("/dashboard/coding");
  const profile = await getCodingProfile();
  // Shown once a test is open. Before the database update for coding tests this is an error, so nothing shows.
  const { data: tests } = await (await createClient()).rpc("coding_tests_mine");
  const done = profile?.done.filter(isProblem).length ?? 0;
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Coding profile</h1>
        <p className="text-sm text-muted-foreground">Your practice on outside coding sites, in one place. Only you can see it.</p>
      </div>
      {!!tests?.length && (
        <Link href="/dashboard/coding/tests" className="flex items-center gap-3 rounded-2xl border border-border p-5 hover:bg-accent/40">
          <Timer className="size-5 shrink-0 text-primary" />
          <span className="flex-1"><span className="block font-semibold">Coding tests</span><span className="text-sm text-muted-foreground">Timed, like an interview, and marked by hidden tests.</span></span>
          <ArrowRight className="size-4 shrink-0" />
        </Link>
      )}
      {!profile ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">The coding profile isn&apos;t open yet. The <Link href="/practice" className="text-primary hover:underline">practice list</Link> is.</CardContent></Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-5">
            <div className="flex min-w-48 flex-1 flex-col gap-2">
              <p className="font-semibold">{done} of {PROBLEMS.length} practice problems done</p>
              <Progress value={(done * 100) / PROBLEMS.length} label="Practice problems done" />
            </div>
            <Link href="/practice" className={buttonVariants()}>Practise <ArrowRight /></Link>
          </div>
          <Accounts profile={profile} />
          <Card>
            <CardHeader>
              <CardTitle>Usernames and certificates</CardTitle>
              <CardDescription>
                Fill in what you use. HackerRank&apos;s skill certificates are free: take a test at{" "}
                <a href="https://www.hackerrank.com/skills-verification" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">hackerrank.com/skills-verification</a>, then paste the certificate&apos;s link here.
              </CardDescription>
            </CardHeader>
            <CardContent><CodingProfileForm profile={profile} /></CardContent>
          </Card>
          <ActionButton action={deleteCodingProfile} fields={{ confirm: "delete" }} variant="outline" size="sm" pendingText="Deleting…" className="items-start"
            confirm="Delete your usernames, certificate links, totals and ticked problems? This can't be undone.">
            Delete my coding profile
          </ActionButton>
        </>
      )}
    </div>
  );
}
