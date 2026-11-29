# RxSchedule

Provider medication ordering with plain-language patient schedules, built on FHIR R4.

- **Live demo:** https://rxschedule-two.vercel.app
- **Context:** Built for the Medblocks FHIR Challenge. Synthetic data only — prototype, not a deployable EHR.

## What it does
- **Patient Directory & Registration:** Search patients by last name, `"Last, First"`, birth year, or `MM/DD/YYYY`, and register new patients with a duplicate check before creation.
- **Patient Chart:** Displays allergy banners, vitals with trend charts, past visits, active conditions, and current medications.
- **Medication Ordering (`New Order`):** RxNorm drug lookup, structured Sig builder with clinical frequency presets, live pharmacy label preview, allergy cross-reactivity alert with required override documentation, and an inspectable FHIR `MedicationRequest` payload.
- **RxSchedule Printout:** Generates a printable daily pill schedule grid (Morning / Noon / Evening / Bedtime) from active `MedicationRequest` resources, alongside weekly and as-needed regimens.

## Key Design Choices
- **No Hard-Deleting Prescriptions:** Orders are discontinued, cancelled, or marked `entered-in-error` via status updates rather than `DELETE` calls, preserving audit history like a real pharmacy system.
- **Locked-Down Server FHIR Proxy:** The FHIR bearer token stays strictly on the server. The browser talks only to `/api/fhir`, an allowlisted proxy that permits only required FHIR resource types and blocks `DELETE` and path traversal.
- **Targeted FHIR Queries:** Fetches only what each view needs using `_count` limits, category filters, and parallel requests.
- **Allergy Safety Gate:** Prescriptions cannot be submitted until patient allergy status is confirmed or an explicit clinical override reason is documented.

## Demo Patients
- **Marcus Delaney:** Simple 3-medication regimen.
- **Evelyn Marlowe:** Complex regimen with a documented penicillin allergy (demonstrates cross-reactivity CDS alert).
- **Priya Raman:** Weekly injectable (`tirzepatide`), scheduled oral medication (`metformin`), and as-needed (`ondansetron`).

## Tech Stack
- Next.js (App Router), TypeScript, Tailwind CSS
- FHIR R4 (Medblocks Sandbox), NLM RxNav / RxNorm API

## Run Locally
```bash
npm install
# Create .env.local with FHIR_BASE_URL and FHIR_TOKEN (never commit this file)
npm run dev
```
