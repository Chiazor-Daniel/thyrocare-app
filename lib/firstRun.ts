import { db } from "./db";
import { getMedication } from "./queries";

export type FirstRunStep = { key: string; title: string; why: string; cta: string; href: string; done: boolean };

const count = (sql: string, id: number) => (db.prepare(sql).get(id) as { n: number }).n;

/** The four things that turn an empty record into a useful one, read from what the patient has actually done. */
export function firstRunSteps(patientId: number): FirstRunStep[] {
  return [
    {
      key: "medication",
      title: "Add your medication",
      why: "So each day's dose can be answered in one tap and your next dose counted down.",
      cta: "Add medication",
      href: "/medications",
      done: !!getMedication(patientId),
    },
    {
      key: "checkin",
      title: "Do your first check-in",
      why: "Pick what has changed and how strong it is. It takes about a minute.",
      cta: "Start check-in",
      href: "/check-in",
      done: count("SELECT count(*) n FROM symptom_entries WHERE patient_id = ?", patientId) > 0,
    },
    {
      key: "lab",
      title: "Add a lab result",
      why: "Upload a report, confirm the values, and your TSH trend starts to draw.",
      cta: "Add lab report",
      href: "/records/labs/new",
      done: count("SELECT count(*) n FROM lab_reports WHERE patient_id = ?", patientId) > 0,
    },
    {
      key: "share",
      title: "Choose who can see it",
      why: "Pick a clinician, tick what they see and set an end date. You can end it any time.",
      cta: "Share access",
      href: "/care/access/new",
      done: count("SELECT count(*) n FROM share_grants WHERE patient_id = ?", patientId) > 0,
    },
  ];
}
