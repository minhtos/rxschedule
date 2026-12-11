import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt =
  "RxSchedule — FHIR R4 Medication Ordering & Patient Schedules";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const SCHEDULE_ROWS = [
  {
    name: "Lisinopril 20 mg",
    reason: "High blood pressure",
    morning: "1 tab",
    evening: "",
    bedtime: "",
  },
  {
    name: "Metformin 500 mg",
    reason: "Type 2 diabetes",
    morning: "1 tab",
    evening: "1 tab",
    bedtime: "",
  },
  {
    name: "Atorvastatin 20 mg",
    reason: "High cholesterol",
    morning: "",
    evening: "",
    bedtime: "1 cap",
  },
];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#F6F5F1",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
        }}
      >
        {/* Top 12px Clinical Teal Accent Bar */}
        <div
          style={{
            width: "100%",
            height: "12px",
            backgroundColor: "#0F766E",
            display: "flex",
          }}
        />

        {/* Main Content Area */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "52px 64px",
            gap: "44px",
          }}
        >
          {/* Left Side (60%) */}
          <div
            style={{
              width: "60%",
              height: "100%",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column" }}>
              {/* Top Pill Badge */}
              <div
                style={{
                  display: "flex",
                  alignSelf: "flex-start",
                  backgroundColor: "#CCFBF1",
                  color: "#0F766E",
                  fontSize: "14px",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  padding: "8px 16px",
                  borderRadius: "9999px",
                  marginBottom: "28px",
                }}
              >
                FHIR R4 · MEDBLOCKS CHALLENGE HONORABLE MENTION
              </div>

              {/* Title */}
              <div
                style={{
                  display: "flex",
                  fontSize: "56px",
                  fontWeight: 800,
                  color: "#1C1917",
                  letterSpacing: "-0.025em",
                  lineHeight: 1.1,
                  marginBottom: "20px",
                }}
              >
                RxSchedule
              </div>

              {/* Subtitle */}
              <div
                style={{
                  display: "flex",
                  fontSize: "26px",
                  color: "#57534E",
                  lineHeight: 1.4,
                  fontWeight: 400,
                }}
              >
                Provider medication ordering that translates FHIR
                MedicationRequests into plain-language daily schedules.
              </div>
            </div>

            {/* Footer URL */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: "20px",
                color: "#0F766E",
                fontWeight: 600,
              }}
            >
              rxschedule-two.vercel.app
            </div>
          </div>

          {/* Right Side (40%): Elevated Mini Schedule Card */}
          <div
            style={{
              width: "40%",
              display: "flex",
              flexDirection: "column",
              backgroundColor: "#FFFFFF",
              border: "1px solid #E5E2DC",
              borderRadius: "16px",
              padding: "24px",
              boxShadow: "0 10px 28px rgba(28, 25, 23, 0.06)",
            }}
          >
            {/* Card Header */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                borderBottom: "1px solid #E5E2DC",
                paddingBottom: "14px",
                marginBottom: "16px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  fontSize: "14px",
                  fontWeight: 700,
                  color: "#0F766E",
                  letterSpacing: "0.02em",
                }}
              >
                Daily Schedule · Universal Medication Grid
              </div>
            </div>

            {/* Column Labels */}
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                marginBottom: "10px",
                fontSize: "11px",
                fontWeight: 700,
                color: "#78716C",
                letterSpacing: "0.04em",
              }}
            >
              <div style={{ display: "flex", flex: 1 }}>MEDICATION</div>
              <div
                style={{
                  display: "flex",
                  width: "58px",
                  justifyContent: "center",
                }}
              >
                MORN
              </div>
              <div
                style={{
                  display: "flex",
                  width: "58px",
                  justifyContent: "center",
                }}
              >
                EVE
              </div>
              <div
                style={{
                  display: "flex",
                  width: "58px",
                  justifyContent: "center",
                }}
              >
                BED
              </div>
            </div>

            {/* 3 Schedule Rows */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              {SCHEDULE_ROWS.map((row) => (
                <div
                  key={row.name}
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    backgroundColor: "#FAF9F6",
                    border: "1px solid #E5E2DC",
                    borderRadius: "10px",
                    padding: "10px 12px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      flex: 1,
                      paddingRight: "8px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        fontSize: "13px",
                        fontWeight: 700,
                        color: "#1C1917",
                      }}
                    >
                      {row.name}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        fontSize: "11px",
                        color: "#78716C",
                        marginTop: "2px",
                      }}
                    >
                      {row.reason}
                    </div>
                  </div>

                  {[row.morning, row.evening, row.bedtime].map((dose, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        width: "54px",
                        height: "30px",
                        marginLeft: "4px",
                        borderRadius: "7px",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "12px",
                        fontWeight: 700,
                        backgroundColor: dose ? "#0F766E" : "#FFFFFF",
                        color: dose ? "#FFFFFF" : "#D6D3D1",
                        border: dose
                          ? "1px solid #0F766E"
                          : "1px solid #E7E5E4",
                      }}
                    >
                      {dose || "—"}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
