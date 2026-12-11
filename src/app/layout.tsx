import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://rxschedule-two.vercel.app"),
  title: "RxSchedule",
  description:
    "Provider medication ordering that translates FHIR MedicationRequests into plain-language daily schedules.",
  openGraph: {
    title: "RxSchedule — FHIR R4 Medication Ordering & Patient Schedules",
    description:
      "Provider medication ordering that translates FHIR MedicationRequests into plain-language daily schedules.",
    url: "https://rxschedule-two.vercel.app",
    siteName: "RxSchedule",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "RxSchedule — FHIR R4 Medication Ordering & Patient Schedules",
    description:
      "Provider medication ordering that translates FHIR MedicationRequests into plain-language daily schedules.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-mist-50 text-slate-900 print:bg-white">
        <div className="border-b border-mist-200/80 bg-mist-100/80 px-4 py-2 text-center text-xs text-mist-900 print:hidden">
          Portfolio Demo Mode (Medblocks FHIR Challenge Honorable Mention) — Live FHIR R4 clinical data. New prescriptions stay in your browser session so you can test schedules and printing; patient edits are disabled.
        </div>
        {children}
      </body>
    </html>
  );
}
