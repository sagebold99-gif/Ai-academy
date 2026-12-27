import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClassTabs } from "@/components/live/class-tabs";
import { MaterialView } from "@/components/live/material-view";
import { PythonRunner } from "@/components/live/python-runner";
import { requireRole } from "@/lib/auth/dal";
import { presentable } from "@/lib/lms/live-materials";
import { getClass, getLiveRoom } from "@/lib/lms/live-room";

export const metadata: Metadata = { title: "Present · Live class" };

/**
 * The tab an instructor shares with the class: decks, notebooks and live code, with no menu, speaker notes or
 * instructor-only items. It sits outside the (app) group so it doesn't get the side menu.
 */
async function Present({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  await requireRole(["instructor", "admin"], `/instructor/present/${sessionId}`);
  const [cls, room] = await Promise.all([getClass(sessionId), getLiveRoom(sessionId)]);
  // `editor` is true only for whoever teaches this class (live_class_room checks).
  if (!cls || !room?.editor) notFound();
  const tabs = [
    ...presentable(room.materials).map((m) => ({ id: m.id, label: m.title, content: <MaterialView material={m} fill /> })),
    { id: "code", label: "Live code", content: <PythonRunner initialCode={room.starter_code} title="Live code" /> },
  ];
  return (
    <>
      <h1 className="truncate text-sm font-medium text-muted-foreground">{cls.title}</h1>
      <ClassTabs tabs={tabs} />
    </>
  );
}

export default function PresentPage({ params }: PageProps<"/instructor/present/[sessionId]">) {
  return (
    <main className="flex w-full flex-1 flex-col gap-1 p-3">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Opening the class…</p>}>
        <Present params={params} />
      </Suspense>
    </main>
  );
}
