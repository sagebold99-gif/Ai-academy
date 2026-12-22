import type { MyQuestion } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { instantConfig, INSTANT_PER_DAY } from "@/lib/tutor-instant";
import { AskTutorForm } from "./tutor-form";

const when = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** Agent team S4: "Ask the tutor" under a lesson, for enrolled learners while the owner has the tutor switched on. */
export async function TutorBox({ lessonId }: { lessonId: string }) {
  const supabase = await createClient();
  const on = await supabase.rpc("learn_tutor_enabled");
  if (on.error || on.data !== true) return null;
  const mine = await supabase.rpc("learn_my_questions", { _lesson: lessonId });
  const questions = (mine.data ?? []) as MyQuestion[];
  return (
    <section aria-labelledby="tutor-heading" className="flex flex-col gap-3 rounded-lg border p-4">
      <div>
        <h2 id="tutor-heading" className="text-base font-semibold">Ask the tutor</h2>
        <p className="text-xs text-muted-foreground">
          {instantConfig()
            ? `An AI tutor answers from this course's lessons, usually in a few seconds for your first ${INSTANT_PER_DAY} questions each day and within a few hours after that. Some answers are checked by a teacher first, and we email you when they're ready. Up to 10 questions a day.`
            : "An AI tutor answers from this course's lessons, usually within a few hours, and we email you when it's ready. Up to 10 questions a day."}
        </p>
      </div>
      <AskTutorForm lessonId={lessonId} />
      {questions.length > 0 && (
        <ul className="flex flex-col gap-3 border-t pt-3">
          {questions.map((q) => (
            <li key={q.id} className="text-sm">
              <p className="font-medium">{q.question}</p>
              <p className="text-xs text-muted-foreground">Asked {when.format(new Date(q.created_at))}</p>
              {q.status === "answered" && q.answer ? (
                <p className="mt-1 whitespace-pre-wrap">{q.answer}</p>
              ) : q.status === "closed" ? (
                <p className="mt-1 text-xs text-muted-foreground">Closed without an answer.</p>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">Waiting for an answer.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
