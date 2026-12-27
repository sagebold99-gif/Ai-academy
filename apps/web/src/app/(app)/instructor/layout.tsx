import { requireRole } from "@/lib/auth/dal";

// Page-level guard. Every action re-checks the role and RLS checks ownership of each course.
export default async function InstructorLayout({ children }: LayoutProps<"/instructor">) {
  await requireRole(["instructor", "admin"], "/instructor");
  // Room under the last button, so the Ask Ada button never sits on it.
  return <div className="flex max-w-6xl flex-col gap-6 pb-20">{children}</div>;
}
