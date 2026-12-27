import type { CSSProperties } from "react";
import { Cormorant_Garamond } from "next/font/google";
import { courseTitleSize, nameSize } from "@/lib/lms/certificate-share";
import { encodeQr, qrSvgPath } from "@/lib/qr";
import type { VerifiedCertificate } from "@/lib/lms/scoring";
import { formatDate } from "@/lib/locale";

const serif = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600"], style: ["normal", "italic"], display: "swap" });


// The certificate is laid out on an A4 landscape sheet, 1123 x 794 CSS px. Every size below is written in those px
// and turned into container units, so the same layout scales from a phone screen to the printed page.
const u = (px: number) => `${(px / 11.23).toFixed(3)}cqw`;

const PAPER = "#fbf9f4";
const INK = "#1c1b2e";
const MUTED = "#5b5a6e";
const ACCENT = "#3730a3";
const RULE = "#c9c4b5";
const SAFFRON = "#F4A51C"; // the logo's prompt colour (docs/brand.md)

const MONO: CSSProperties = { fontFamily: "var(--font-geist-mono), ui-monospace, monospace" };
const CAPS: CSSProperties = { fontSize: u(12), letterSpacing: "0.08em", textTransform: "uppercase", color: MUTED };

/** The Prompt Sail mark (docs/brand.md): ">_" drawn as a sailboat, on a 64-unit grid. `sail` colours the prompt alone. */
function Mark({ size, color, sail = color }: { size: string; color: string; sail?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" style={{ width: size, height: size }} fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 10 L41 25.5 L19 41" stroke={sail} strokeWidth="7.5" />
      <path d="M9 47 H55 L49.5 55 H14.5 Z" fill={color} strokeWidth="2" />
    </svg>
  );
}

function Seal() {
  return (
    <svg role="img" aria-label="Ship AI Academy seal" viewBox="0 0 140 140" style={{ width: u(124), height: u(124) }}>
      <defs>
        <path id="cert-seal-ring" d="M70 70 m-50 0 a50 50 0 1 1 100 0 a50 50 0 1 1 -100 0" />
      </defs>
      <circle cx="70" cy="70" r="66" fill="none" stroke={ACCENT} strokeWidth="2" />
      <circle cx="70" cy="70" r="61" fill="none" stroke={ACCENT} strokeWidth="1" strokeDasharray="2 3" />
      <circle cx="70" cy="70" r="40" fill={ACCENT} />
      <text fill={ACCENT} style={{ fontFamily: "var(--font-geist-sans), system-ui, sans-serif", fontSize: 10.5, fontWeight: 600, letterSpacing: 1.6 }}>
        <textPath href="#cert-seal-ring">SHIP AI ACADEMY · VERIFIED CERTIFICATE ·</textPath>
      </text>
      <g transform="translate(52 52) scale(0.5625)" fill="none" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 10 L41 25.5 L19 41" stroke={SAFFRON} strokeWidth="7.5" />
        <path d="M9 47 H55 L49.5 55 H14.5 Z" fill="#ffffff" strokeWidth="2" />
      </g>
    </svg>
  );
}

function Qr({ url }: { url: string }) {
  const m = encodeQr(url);
  const n = m.length;
  return (
    <svg role="img" aria-label="QR code that opens this certificate's verify page" viewBox={`-1 -1 ${n + 2} ${n + 2}`} shapeRendering="crispEdges" style={{ width: u(62), height: u(62), flex: "none" }}>
      <rect x="-1" y="-1" width={n + 2} height={n + 2} fill="#ffffff" />
      <path fill={INK} d={qrSvgPath(m)} />
    </svg>
  );
}

export type CertificateDocumentProps = {
  cert: VerifiedCertificate;
  /** Full public verify URL; the QR code opens it. */
  verifyUrl: string;
  /** The same address as printed (no scheme). */
  verifyDisplay: string;
  /** Registered business name from LEGAL_NAME; printed under "Issued by Ship AI Academy" when it differs. */
  legalName: string;
};

/**
 * The certificate itself: always light "paper", whatever the site theme, and one A4 landscape page when printed.
 * Renders any certificate from verify_certificate(), so certificates issued before this design show in it too.
 */
export function CertificateDocument({ cert, verifyUrl, verifyDisplay, legalName }: CertificateDocumentProps) {
  const instructor = cert.instructor_name?.trim();
  return (
    <article
      aria-label={`Certificate of completion for ${cert.recipient_name}`}
      className="@container relative w-full overflow-hidden rounded-md shadow-[0_1px_2px_rgba(20,20,40,.06),0_12px_32px_rgba(20,20,40,.10)] [-webkit-print-color-adjust:exact] [print-color-adjust:exact] print:w-[296mm] print:rounded-none print:shadow-none"
      style={{
        aspectRatio: "1123 / 794",
        background: PAPER,
        color: INK,
        fontFamily: "var(--font-geist-sans), system-ui, sans-serif",
      }}
    >
      <div aria-hidden className="absolute" style={{ inset: u(26), border: `max(1px, ${u(2)}) solid ${ACCENT}` }} />
      <div aria-hidden className="absolute" style={{ inset: u(34), border: `1px solid ${RULE}` }} />
      <div aria-hidden className="absolute" style={{ left: u(381), top: u(210), opacity: 0.045 }}>
        <Mark size={u(360)} color={ACCENT} />
      </div>

      <div className="absolute flex flex-col" style={{ inset: u(34), padding: `${u(30)} ${u(56)} ${u(26)}` }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center" style={{ gap: u(10) }}>
            <span className="grid place-items-center" style={{ width: u(34), height: u(34), borderRadius: u(9), background: ACCENT }}>
              <Mark size={u(26)} color="#ffffff" sail={SAFFRON} />
            </span>
            <span style={{ fontSize: u(19), fontWeight: 600, letterSpacing: "-0.01em" }}>Ship AI Academy</span>
          </div>
          <p style={{ ...CAPS, margin: 0 }}>
            Certificate ID <span style={{ ...MONO, color: INK, letterSpacing: "0.02em", marginLeft: u(6) }}>{cert.code}</span>
          </p>
        </div>

        <div className="flex flex-col items-center text-center" style={{ marginTop: u(34) }}>
          <p style={{ fontSize: u(14), fontWeight: 600, letterSpacing: "0.34em", textTransform: "uppercase", color: ACCENT }}>Certificate of completion</p>
          <p style={{ marginTop: u(22), fontSize: u(16), color: MUTED }}>This certifies that</p>
          <h1
            className={`${serif.className} text-balance`}
            style={{ marginTop: u(6), fontSize: `${nameSize(cert.recipient_name)}cqw`, fontStyle: "italic", fontWeight: 600, lineHeight: 1.08, maxWidth: u(900) }}
          >
            {cert.recipient_name}
          </h1>
          <div aria-hidden className="flex items-center" style={{ gap: u(10), marginTop: u(12) }}>
            <span style={{ width: u(120), height: 1, background: RULE }} />
            <span style={{ width: u(7), height: u(7), transform: "rotate(45deg)", background: ACCENT }} />
            <span style={{ width: u(120), height: 1, background: RULE }} />
          </div>
          <p style={{ marginTop: u(16), fontSize: u(16), color: MUTED }}>has successfully completed the course</p>
          <p className="text-balance" style={{ marginTop: u(8), fontSize: `${courseTitleSize(cert.course_title)}cqw`, fontWeight: 600, letterSpacing: "-0.015em", lineHeight: 1.2, maxWidth: u(820) }}>
            {cert.course_title}
          </p>
          <p style={{ marginTop: u(12), fontSize: u(15), color: MUTED }}>
            with a final score of <strong style={{ color: INK, fontWeight: 600 }}>{cert.score_pct}%</strong>
            {instructor ? <> · Instructor: {instructor}</> : null}
          </p>
        </div>

        <div className="mt-auto grid grid-cols-3 items-end" style={{ gap: u(24) }}>
          <div className="flex flex-col" style={{ gap: u(6) }}>
            <span style={{ fontSize: u(17), fontWeight: 500 }}>{formatDate(cert.issued_at, "long")}</span>
            <span style={{ height: 1, width: u(220), background: INK }} />
            <span style={CAPS}>Date of issue</span>
          </div>
          <div className="flex justify-center">
            <Seal />
          </div>
          <div className="flex flex-col items-end text-right" style={{ gap: u(6) }}>
            <span style={{ fontSize: u(17), fontWeight: 500 }}>For Ship AI Academy</span>
            <span style={{ height: 1, width: u(220), background: INK }} />
            <span style={CAPS}>Authorised signatory</span>
          </div>
        </div>

        <div className="flex items-center justify-between" style={{ marginTop: u(22), paddingTop: u(16), borderTop: "1px solid #ddd8ca", gap: u(24) }}>
          <div className="flex items-center" style={{ gap: u(14) }}>
            <Qr url={verifyUrl} />
            <div className="flex flex-col" style={{ gap: u(3) }}>
              <span style={{ fontSize: u(13), fontWeight: 600 }}>Scan to verify, or visit</span>
              <span style={{ ...MONO, fontSize: u(12.5), color: "#3a3950", overflowWrap: "anywhere" }}>{verifyDisplay}</span>
            </div>
          </div>
          <p className="text-right" style={{ fontSize: u(12.5), color: MUTED, lineHeight: 1.45 }}>
            Issued by Ship AI Academy
            {legalName && legalName !== "AI Academy" && legalName !== "Ship AI Academy" ? (
              <>
                <br />
                {legalName}
              </>
            ) : null}
          </p>
        </div>
      </div>

      {cert.revoked && (
        <div className="absolute inset-0 grid place-items-center" style={{ background: "rgba(251,249,244,.55)" }}>
          <span
            className="-rotate-12 font-bold uppercase"
            style={{ border: `${u(5)} solid #b91c1c`, color: "#b91c1c", padding: `${u(8)} ${u(28)}`, fontSize: u(44), letterSpacing: "0.2em", borderRadius: u(8) }}
          >
            Revoked
          </span>
        </div>
      )}
    </article>
  );
}
