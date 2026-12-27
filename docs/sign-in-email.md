# Email sign-in: how it works and what to set up

Updated 2026-12-24. Production: https://shipaiacademy.com, Supabase project ai-academy-prod.

## What went wrong (2026-12-22)

Supabase's auth logs showed three separate causes:

1. **The link only worked in the browser that asked for it.** The app used PKCE links. A PKCE link needs a cookie
   from the browser where you typed your email, so it failed when the email was opened on a phone, in a mail app's
   own browser, or in another browser. The app then showed an error, and opening the link again gave
   "That sign-in link has expired or was already used" because each link works once.
2. **No code in the email.** The page offered a code box, but Supabase's default email has a link only.
3. **Supabase's built-in email sender is for testing.** It only delivers to members of the Supabase project's team,
   sends about 2 to 30 emails an hour in total, and its templates can't be changed. Real students won't get emails
   until a custom SMTP sender is set up.

## What the app does now (PR "sign-in works on any device")

- The login page asks Supabase for a link without PKCE. The link lands on `/auth/link`, which signs in whatever
  browser opens it: phone, mail app or computer.
- If the link is opened a second time in a browser that is already signed in, it just goes on to the dashboard.
- After sending, the page shows a code box too. It works once the email template below includes the code.
- The waiting tab still moves on by itself when the link is opened in the same browser (PR #54).
- Old PKCE links already in inboxes still go to `/auth/confirm` and work in the browser that asked for them.

## Rishi's steps in Supabase (ai-academy-prod)

### 1. Custom SMTP sender (needed before anyone outside the Supabase team can sign in)

**Now (2026-12-24): Resend.** Host `smtp.resend.com`, port `465`, username `resend`, password = a Resend API key,
sender `noreply@shipaiacademy.com`, name `AI Academy`. Resend free allows 100 emails a day and 3,000 a month. A test
code to the [TEST] student arrived in under 25 seconds and signed in. Domain setup: [custom-domain.md](custom-domain.md).

Earlier, before the domain, it used Gmail SMTP from sagebold99@gmail.com (about 500 emails a day):

1. In the sagebold99 Google account, turn on 2-Step Verification, then create an App password
   (Google Account > Security > App passwords). Keep it private; paste it only into Supabase.
2. Supabase > ai-academy-prod > Authentication > Emails > SMTP Settings > Enable custom SMTP:
   - Sender email: `sagebold99@gmail.com`, Sender name: `AI Academy`
   - Host: `smtp.gmail.com`, Port: `587`
   - Username: `sagebold99@gmail.com`, Password: the App password
3. Authentication > Rate Limits: raise "emails sent per hour" (for example to 30).

Other free senders (Brevo, Resend) also work but need a verified sender or your own domain.

### 2. Email templates (after step 1, templates become editable)

Authentication > Emails > Templates. Put the same body in **Magic Link** and in **Confirm signup** (new students
get Confirm signup the first time):

Subject: `Your Ship AI Academy sign-in code`

```html
<p style="margin:0 0 20px"><img src="{{ .SiteURL }}/brand/prompt-sail-tile-96.png" width="32" height="32" alt="" style="vertical-align:middle;border:0;border-radius:7px;margin-right:8px"><span style="vertical-align:middle;font-weight:700;color:#14142B">Ship AI</span> <span style="vertical-align:middle;font-weight:500;color:#5B5B76">Academy</span></p>
<h2>Your Ship AI Academy sign-in code</h2>
<p style="font-size:28px;font-weight:600;letter-spacing:4px">{{ .Token }}</p>
<p>Type this code on the sign-in page, or <a href="{{ .SiteURL }}/auth/email?token_hash={{ .TokenHash }}&type=email&redirect_to={{ .RedirectTo }}">open the sign-in page</a> and press the button there.</p>
<p>The code and link work once and expire in an hour. If you asked more than once, use the newest email.</p>
```

The file copies are `supabase/templates/magic_link.html` and `supabase/templates/confirm_signup.html`. The first line is the
Prompt Sail logo ([brand.md](brand.md)), loaded from the site, so it shows once the site serves `/brand/prompt-sail-tile-96.png`.

Why the link goes to `/auth/email` and not `{{ .ConfirmationURL }}` (changed 2026-12-25): mail scanners open every
link in a new email. Zoho did it about 8 seconds after each sign-in email landed, and Outlook Safe Links and Mimecast
do the same. `{{ .ConfirmationURL }}` is Supabase's verify URL, so the scanner's visit used up the one-time token and
the code in the same email stopped working. `/auth/email` only shows a "Sign in to AI Academy" button; the token is
spent when the person presses it (a POST that a scanner doesn't make). Production's Confirm signup template was found
on 2026-12-25 with a link only and no code, so it gets the same body.

### 3. Check these settings

- Authentication > URL Configuration: Site URL `https://shipaiacademy.com`, Redirect URLs include
  `https://shipaiacademy.com/**` and `https://ai-academy-prod.vercel.app/**`.
- Authentication > Sign In / Providers > Email: Email OTP Expiration `3600` seconds, Email OTP Length `6` (production was found on `8` on 2026-12-24; the sign-in page accepts 6 to 10 digits, so either works).
