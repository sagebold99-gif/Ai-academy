import { ImageResponse } from "next/og";
import { verifyCertificate } from "@/lib/lms/certificates";
import { certificateDisplayUrl } from "@/lib/lms/certificate-share";
import { publicEnv } from "@/lib/env";

// The picture LinkedIn and other sites show when someone shares a certificate link.
export const alt = "AI Academy certificate of completion";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const DATE = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const ACCENT = "#3730a3";

function Mark({ px }: { px: number }) {
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3 3 8l9 5 9-5-9-5Z" />
      <path d="M7 10.5V15c0 1.5 2.2 3 5 3s5-1.5 5-3v-4.5" />
    </svg>
  );
}

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const cert = await verifyCertificate(decodeURIComponent((await params).code));
  const valid = cert && !cert.revoked;
  const name = valid ? cert.recipient_name : "Verify an AI Academy certificate";
  const course = valid ? cert.course_title : "Enter the code printed on the certificate";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#fbf9f4", color: "#1c1b2e", padding: 22 }}>
        <div style={{ flex: 1, display: "flex", border: `2px solid ${ACCENT}`, padding: 8 }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", border: "1px solid #c9c4b5", padding: "44px 60px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 48, height: 48, borderRadius: 12, background: ACCENT }}>
                <Mark px={28} />
              </div>
              <div style={{ fontSize: 28, fontWeight: 600 }}>AI Academy</div>
            </div>
            <div style={{ marginTop: 48, fontSize: 20, fontWeight: 600, letterSpacing: 6, textTransform: "uppercase", color: ACCENT }}>
              Certificate of completion
            </div>
            <div style={{ marginTop: 14, fontSize: name.length > 28 ? 60 : 80, fontWeight: 600, lineHeight: 1.05 }}>{name}</div>
            <div style={{ marginTop: 18, fontSize: course.length > 50 ? 28 : 36, fontWeight: 600, color: "#33324a" }}>{course}</div>
            <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", fontSize: 22, color: "#4a4960" }}>
              <div style={{ display: "flex", color: valid ? "#166534" : "#4a4960" }}>
                {valid ? `Verified · Issued ${DATE.format(new Date(cert.issued_at))}` : `${certificateDisplayUrl(publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, ""))}/certificates`}
              </div>
              <div style={{ display: "flex" }}>{valid ? cert.code : ""}</div>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
