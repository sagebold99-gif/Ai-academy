import { requireRole } from "@/lib/auth/dal";

// Page-level guard. Every action re-checks the role and RLS checks ownership of each course.
export default async function InstructorLayout({ children }: LayoutProps<"/instructor">) {
  await requireRole(["instructor", "admin"], "/instructor");
  return <div className="flex max-w-6xl flex-col gap-6">{children}</div>;
}
