import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { phoneSignInEnabled } from "@/lib/auth/providers";
import { createClient } from "@/lib/supabase/server";
import { CourseEmailsForm } from "@/components/suggest/course-emails-form";
import { ProfileForm } from "./profile-form";
import { SignInPhone } from "./sign-in-phone";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUser("/profile");
  const phoneOn = await phoneSignInEnabled();
  // The confirmed sign-in mobile lives on the auth account (auth.users.phone), not on the profile row.
  const authPhone = phoneOn ? (await (await createClient()).auth.getUser()).data.user?.phone || null : null;
  // Missing until migration 20270105000000 is applied: the card is then left out.
  const offers = await (await createClient()).rpc("learn_my_offers");
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Your profile</CardTitle>
          <CardDescription>Signed in as {user.email}. Email changes go through Supabase Auth re-verification.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm profile={user.profile} />
        </CardContent>
      </Card>
      {!offers.error && (
        <Card>
          <CardHeader>
            <CardTitle>Emails about courses</CardTitle>
            <CardDescription>Reminders about a course you joined have their own stop link in each email. This is separate.</CardDescription>
          </CardHeader>
          <CardContent>
            <CourseEmailsForm on={offers.data === true} />
          </CardContent>
        </Card>
      )}
      {phoneOn && (
        <Card>
          <CardHeader>
            <CardTitle>Sign in with your mobile</CardTitle>
            <CardDescription>We text a one-time code to this number when you sign in. It is never shown to anyone.</CardDescription>
          </CardHeader>
          <CardContent>
            <SignInPhone current={authPhone} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
