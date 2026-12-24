import { describe, expect, it } from "vitest";
import { PermanentError, render } from "../src/templates.js";

const SITE = "https://ai-academy-prod.vercel.app";

describe("instructor_checklist", () => {
  it("lists the checklist for a course, with the approved opening line", () => {
    const m = render("instructor_checklist", {
      fullName: "Tara Teacher", courseTitle: "Draft RAG basics", note: "Your course is coming along <well>.",
      items: ["Done: Add content to every lesson", "To do: Write 3 to 8 learning outcomes"],
    }, SITE);
    expect(m.subject).toBe("Your course checklist: Draft RAG basics");
    expect(m.text).toContain("Hi Tara,");
    expect(m.text).toContain("- To do: Write 3 to 8 learning outcomes");
    expect(m.text).toContain(`${SITE}/instructor`);
    expect(m.html).toContain("coming along &lt;well&gt;.");
    expect(m.html).toContain("<li>Done: Add content to every lesson</li>");
  });

  it("is an onboarding list when there is no course yet", () => {
    const m = render("instructor_checklist", { fullName: null, items: ["To do: Create your first course"], note: "Welcome." }, SITE);
    expect(m.subject).toBe("Getting started as an AI Academy instructor");
    expect(m.text).toContain("Hi there,");
    expect(m.text).toContain("get your first course ready");
  });
});

describe("admissions_suggestion", () => {
  it("links the public course pages, says why it was sent, and carries no price", () => {
    const m = render("admissions_suggestion", {
      fullName: "Bina Bio", note: "You use Python and SQL already.",
      courses: [{ title: "Shipping RAG to Production", slug: "shipping-rag" }, { title: "Bad", slug: "../admin" }],
      price: "₹1,50,000",
    }, SITE);
    expect(m.subject).toBe("A course to start with: Shipping RAG to Production");
    expect(m.text).toContain(`${SITE}/courses/shipping-rag`);
    expect(m.text).not.toContain("admin");
    expect(m.text).toContain("because you signed up");
    expect(m.text + m.html).not.toMatch(/₹|price|1,50,000/i);
    expect(m.html).toContain(`<a href="${SITE}/courses/shipping-rag">Shipping RAG to Production</a>`);
  });

  it("refuses an email with no course to suggest", () => {
    expect(() => render("admissions_suggestion", { courses: [{ title: "x", slug: "Not A Slug" }] }, SITE)).toThrow(PermanentError);
  });
});
