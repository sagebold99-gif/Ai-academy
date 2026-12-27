// The three-step tour shown once to a signed-in learner on the dashboard (src/components/onboarding-tour.tsx).

export type TourStep = { target: "course" | "ada" | "progress"; title: string; body: string };

export const TOUR_STEPS: readonly TourStep[] = [
  {
    target: "course",
    title: "Your course",
    body: "This is where your learning starts. Start or Resume opens your next lesson, and Syllabus shows every module.",
  },
  {
    target: "ada",
    title: "Ask Ada",
    body: "Ada, the AI assistant, is on every page for questions about the academy. Under each lesson you can also ask Ada about that lesson.",
  },
  {
    target: "progress",
    title: "Your progress",
    body: "Completed lessons, time and quiz scores add up here. When every lesson is done, the course leads you to the exam and certificate.",
  },
];

/** Per person, so a second account on the same computer still sees the tour. */
export const tourKey = (userId: string) => `aa:tour:v1:${userId}`;
