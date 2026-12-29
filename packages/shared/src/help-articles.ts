// The help articles: what the academy's pages and docs say, written for the people who use the site.
// Ada's chat (apps/web/src/lib/ada) and the Help desk (services/content/src/agents/support.ts) search the same
// articles (help-search.ts), so both give the same answer.
//
// Keep each article short, true and in plain words. When a page or rule changes, change its article in the same
// pull request. Internal docs (docs/) are NOT shown to people: they hold setup notes and account details, so
// everything Ada may say is copied here on purpose.

/** Who is asking. Visitors are signed out. */
export type HelpAudience = "visitor" | "learner" | "instructor" | "admin";

export type HelpArticle = {
  id: string;
  title: string;
  /** A page on this site where the person can act or read more. Always a path starting with "/". */
  href: string;
  /** Who may read it. "all" includes signed-out visitors. */
  audience: "all" | Exclude<HelpAudience, "visitor">;
  /** Extra words people use for this subject, to help the search. */
  keywords: string;
  body: string;
};

export const HELP_ARTICLES: readonly HelpArticle[] = [
  // Getting started
  {
    id: "sign-in",
    title: "Signing in",
    href: "/login",
    audience: "all",
    keywords: "login log in sign up register account code email otp google password",
    body: "Sign in at /login with your email address: we email you a one-time sign-in code, so there is no password to remember. If the page shows a Google button, you can use that instead. The same page creates your account the first time. If the code doesn't arrive in a few minutes, check spam, then ask for a new code. Never share a sign-in code with anyone, including us.",
  },
  {
    id: "profile",
    title: "Your profile and the name on certificates",
    href: "/profile",
    audience: "all",
    keywords: "name change profile details edit account photo certificate name spelling",
    body: "Change your name and details on Profile (/profile). The name on your profile is the name printed on certificates you claim later, so set it as you want it shown before you claim one. A certificate already issued keeps its name; ask the help desk if it needs correcting.",
  },
  {
    id: "courses",
    title: "Finding and starting a course",
    href: "/courses",
    audience: "all",
    keywords: "catalog explore browse course start enroll join free paid learning path",
    body: "Explore courses lists every published course (/courses). A free course starts with one press of Enroll. A paid course opens after checkout. Learning paths group courses in order. Your courses then show on My learning (/dashboard), with a Continue button that takes you back to the last lesson you viewed.",
  },
  {
    id: "tiers",
    title: "Self-paced or live cohort",
    href: "/courses",
    audience: "all",
    keywords: "tier cohort self paced live classes 1:1 sessions price difference upgrade switch",
    body: "A course can be sold two ways. Self-paced gives you every lesson, lab, quiz, exam, the AI tutor, the course discussion, open live classes and the certificate. The live cohort adds cohort-only live classes and 1:1 sessions (capstone review, mock interview, resume review, career chat, doubt session). Each course page compares the two side by side. If you already have the self-paced course and want the cohort, send a help request and the team will sort it out.",
  },
  // Learning
  {
    id: "lessons-progress",
    title: "Lessons and progress",
    href: "/dashboard",
    audience: "learner",
    keywords: "lesson complete progress mark done resume video continue stuck not saving",
    body: "Open a course from My learning (/dashboard). Mark each lesson complete when you finish it; progress and the Continue button use these marks. Videos remember where you stopped. If a lesson won't open or progress doesn't save, reload the page once, then send a help request with the course and lesson name.",
  },
  {
    id: "tutor",
    title: "Asking the AI tutor about a lesson",
    href: "/dashboard",
    audience: "learner",
    keywords: "tutor question lesson explain doubt ask teacher answer",
    body: "Under each lesson of a course you are enrolled in there is a box to ask Ada, the AI tutor, about that lesson. She answers from the course's own lessons, usually in seconds, and a teacher follows up when she isn't sure. You can ask up to 10 lesson questions a day there. This chat can explain the lesson you have open too, in simpler words or with another example. Under the lesson, More ways to learn this has extra things to read, watch or try. For questions about your account, payments or certificates, ask here in this chat or send a help request instead.",
  },
  {
    id: "quizzes",
    title: "Quizzes",
    href: "/dashboard",
    audience: "learner",
    keywords: "quiz score retake attempt pass fail answers marks",
    body: "Quiz lessons show your score and which answers were right as soon as you submit. Your best attempt counts toward the course score. Ada won't give you the answers to a quiz or exam, but she can explain the lesson behind a question.",
  },
  {
    id: "exams",
    title: "Final exams",
    href: "/dashboard",
    audience: "learner",
    keywords: "exam final test timer attempt result grade",
    body: "When a course has a published final exam, it appears on the course page in My learning. Your best finished attempt counts toward your course score. Start an exam only when you have time to finish it. If something goes wrong during an exam (the page fails, time runs out because of an error), send a help request at once with the course name and the time it happened.",
  },
  {
    id: "score-certificate",
    title: "Your course score and certificate",
    href: "/dashboard/certificates",
    audience: "learner",
    keywords: "certificate claim get score pass mark requirements download pdf print",
    body: "Each course page in My learning has a Your score card: your overall score, each part (quizzes, assignments, exams) and what is still needed. When you meet the course's rules, a Get my certificate button appears. Your certificates are listed on Certificates (/dashboard/certificates). Open one to download it as a PDF, share it or print it.",
  },
  {
    id: "verify-certificate",
    title: "Checking a certificate is real",
    href: "/certificates",
    audience: "all",
    keywords: "verify certificate code check employer genuine valid revoked",
    body: "Anyone can check a certificate at /certificates by entering its code, or by opening the certificate's own link. The page shows the name, course, score and dates printed on it, and says if it was revoked.",
  },
  {
    id: "discussion",
    title: "Course discussion",
    href: "/dashboard",
    audience: "learner",
    keywords: "discussion forum community question reply instructor answer",
    body: "Each course in My learning has a Discussion page where learners and the instructor talk. You can ask up to 10 questions and post up to 50 replies a day. When the instructor answers your question, we email you.",
  },
  {
    id: "sessions",
    title: "1:1 sessions",
    href: "/dashboard/sessions",
    audience: "learner",
    keywords: "1:1 one on one session mentor mock interview resume review capstone career chat doubt book",
    body: "Learners in a course's live cohort can ask for a 1:1 session on 1:1 sessions (/dashboard/sessions): capstone review, mock interview, resume review, career chat or doubt session. You can have two open requests at a time. A person on the team books a date and a joining link, or replies with a note, and we email you either way. Nothing is booked automatically.",
  },
  {
    id: "careers",
    title: "Career help",
    href: "/careers",
    audience: "all",
    keywords: "career job placement interview resume portfolio hiring soft skills practice check scene",
    body: "The Careers page (/careers) explains how to present your capstone, write it on your resume and prepare for interviews. It also has a one-minute soft-skills scene to practise with, and, once it is open, a free skill check that puts short practice lessons in order for the learner (/dashboard/skills). Only the learner can see that result, and can delete it there. It is a practice check, not a psychological test. The academy does not promise jobs or placements.",
  },
  // Money
  {
    id: "checkout",
    title: "Buying a course",
    href: "/courses",
    audience: "all",
    keywords: "buy pay payment checkout price gst upi card coupon discount order",
    body: "Press Buy on a course page to open checkout, which shows the price, GST and the total before you pay. Coupons work on either tier. An order holds its price for a short time; you can cancel it from its order page at any time before paying, at no cost. Your course opens as soon as the payment is confirmed, usually within a few minutes.",
  },
  {
    id: "payment-problem",
    title: "Paid but the course didn't open",
    href: "/dashboard/orders",
    audience: "learner",
    keywords: "paid not enrolled access missing payment failed deducted charged pending money debited",
    body: "Check Orders (/dashboard/orders): an order marked Paid opens the course on My learning. If money left your account but the order still says Waiting for payment, wait 30 minutes, because banks sometimes confirm late. If the course hasn't opened within 24 hours of a successful payment, send a help request with the order date and the amount; a person on the team checks it with the payment partner. Never send card numbers, UPI PINs or bank passwords to anyone.",
  },
  {
    id: "invoices",
    title: "Invoices and GST",
    href: "/dashboard/orders",
    audience: "learner",
    keywords: "invoice gst bill receipt tax pdf download credit note",
    body: "Every paid order has a GST invoice on Orders (/dashboard/orders). Open it and print it or save it as a PDF from your browser. When a refund is made, a credit note is issued against the invoice.",
  },
  {
    id: "refunds",
    title: "Refunds and cancellations",
    href: "/refunds",
    audience: "all",
    keywords: "refund money back cancel cancellation charged twice double payment return",
    body: "Course fees are non-refundable, so read the course page and try any free preview lessons before you buy. You can cancel an order for free any time before paying. Money is still returned if you were charged twice or charged the wrong amount, if you were charged but couldn't be given access to the course, or where the law requires it. To report a wrong charge, send a help request with your order number (from your order page). Returned money goes back to the method you paid with; banks usually take 5 to 7 working days, and access to a refunded course ends. Ada can't approve refunds: a person on the team decides.",
  },
  {
    id: "affiliate",
    title: "Affiliate and referral links",
    // Not /affiliate: only affiliates can open it, and Ada was sending every learner there (3-day test, Dec 27).
    href: "/contact",
    audience: "all",
    keywords: "affiliate referral link commission earn payout invite friend",
    body: "Affiliates are people the team has signed up to share the academy. Each gets a referral link on their own Affiliate page and earns a commission on paid orders that come through it. A refunded order reverses its commission. Payouts are prepared and approved by a person on the team. To ask about becoming an affiliate, write to the team from the contact page.",
  },
  // Help
  {
    id: "help-desk",
    title: "Getting help from a person",
    href: "/dashboard/help",
    audience: "all",
    keywords: "help support contact human person agent ticket complaint problem bug issue email",
    body: "When Ada can't settle something she asks whether to raise a ticket, writes it for you and asks for missing details; you check it and send it. You can also send a request from Help (/dashboard/help). You can send 5 a day. Our AI help desk answers here and by email. A person on the team handles payments, results, certificates, accounts, complaints and anything the help desk can't answer. Write which course and lesson, what you tried and what happened. Never share passwords, sign-in codes or card details. Signed out, you can also use the Contact page (/contact).",
  },
  {
    id: "privacy",
    title: "Your data and privacy",
    href: "/privacy",
    audience: "all",
    keywords: "privacy data delete account personal information gdpr export",
    body: "The Privacy page (/privacy) explains what we keep and why. To get a copy of your data or have your account deleted, send a help request; a person on the team handles it.",
  },
  {
    id: "about-ada",
    title: "About Ada",
    href: "/dashboard/help",
    audience: "all",
    keywords: "ada ai bot assistant who are you human real person",
    body: "Ada is the academy's AI support assistant, not a person. She answers from these help articles and, when you are signed in, from the lesson you have open and your own courses, orders, certificates and help requests. She can't change anything on your account, take payments or approve refunds. When something needs a person, she writes a help request for you to check and send.",
  },
  // Instructors
  {
    id: "builder",
    title: "Building a course",
    href: "/instructor",
    audience: "instructor",
    keywords: "course builder create course module lesson add edit draft video quiz instructor",
    body: "Course builder (/instructor) lists the courses you teach. Inside a course, Details holds the title, description and prices; then add modules and lessons (text, video or quiz). A new course starts as a draft, and nobody sees it until you publish it.",
  },
  {
    id: "publish",
    title: "Getting a course published",
    href: "/instructor",
    audience: "instructor",
    keywords: "publish unpublish review submit approve live draft status course not visible",
    body: "A course is visible on the site only once it is published. Press Publish at the top of the course in Course builder; a course needs at least one lesson first. Once published, learners see lesson changes right away. To remove a module or lesson, unpublish the course first. Unpublish hides the course page again.",
  },
  {
    id: "grading",
    title: "Grading rules and assignments",
    href: "/instructor",
    audience: "instructor",
    keywords: "grading weights pass mark assignment submissions grade feedback certificate rules",
    body: "Each course's Grading tab sets the weights for quizzes, assignments and exams (they must add up to 100), the pass mark, whether every lesson and exam is required, and whether certificates are on. Submitted assignments wait on the course's Assignments page for your grade and feedback.",
  },
  {
    id: "learners-view",
    title: "Your learners and scores",
    href: "/instructor",
    audience: "instructor",
    keywords: "learners students enrolled scores progress list who joined",
    body: "Each course's Learners page shows who is enrolled, their lessons done, each part of their score, and whether they can claim or hold a certificate. It shows only your own courses' learners.",
  },
  {
    id: "live-classes",
    title: "Live classes",
    href: "/instructor",
    audience: "instructor",
    keywords: "live class session schedule zoom meet link cohort office hours",
    body: "Schedule live classes on a course's Live tab, with a date, a joining link and who may join: everyone enrolled or the live cohort only. The course page then shows the next live class. Weekly office hours work the same way.",
  },
  {
    id: "cohort-setup",
    title: "Selling a live cohort",
    href: "/instructor",
    audience: "instructor",
    keywords: "cohort price seats start date tier setup sell",
    body: "On a course's Details page, the Live cohort tier box takes the cohort price, and optionally a start date, a seat cap and a line on what the cohort includes. Leave the price empty to sell self-paced only. When the seats are full, cohort checkout stops and self-paced stays on sale.",
  },
  // Admins
  {
    id: "admin-desk",
    title: "Where admin work waits",
    href: "/admin/inbox",
    audience: "admin",
    keywords: "admin inbox approvals desk help requests agent team stop switch",
    body: "Admin > Inbox counts everything waiting. Admin > Approvals holds every outward draft from the agent team; only the superadmin can approve, reject or send back. Help requests are on Admin > Help requests, and the agent team, its budget and its stop switch on Admin > Agent team.",
  },
];

export function articleById(id: string): HelpArticle | undefined {
  return HELP_ARTICLES.find((a) => a.id === id);
}
