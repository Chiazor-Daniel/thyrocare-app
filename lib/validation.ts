import { z } from "zod";

/** Every value that crosses a trust boundary is parsed with these schemas. */

const id = z.coerce.number().int().positive();
const shortText = (max: number) => z.string().trim().max(max);

export const severitySchema = z.enum(["Mild", "Moderate", "Severe"]);
export const onsetSchema = z.enum(["Today", "This week", "Over 2 weeks"]);
export const durationSchema = z.enum(["Less than a day", "A few days", "Over a week"]);
export const trendSchema = z.enum(["Better", "About the same", "Worse"]);
export const medRelationshipSchema = z.enum(["Before my dose", "After my dose", "Unsure", "Not related"]);

export const checkInItemSchema = z.object({
  code: shortText(40).regex(/^[a-z0-9_]+$/, "Unknown symptom code"),
  label: shortText(80).min(1),
  severity: severitySchema,
  onset: onsetSchema.nullish(),
  duration: durationSchema.nullish(),
  trend: trendSchema.nullish(),
});

export const checkInSchema = z
  .object({
    items: z.array(checkInItemSchema).max(20),
    noneReported: z.boolean().default(false),
    note: shortText(2000).default(""),
    context: shortText(500).default(""),
    medRelationship: medRelationshipSchema.nullish().default(null),
    /** Emergency card must be acknowledged before the entry is saved. */
    acknowledged: z.boolean().default(false),
    /** Entry began as a spoken note that the patient reviewed and corrected. */
    voice: z.boolean().default(false),
  })
  .refine((d) => d.items.length > 0 || d.noneReported, { message: "Choose at least one symptom, or say none." });

export type CheckInInput = z.infer<typeof checkInSchema>;

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const password = z.string().min(10, "Use at least 10 characters").max(200);
const timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "Unknown time zone");
const optionalDate = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v))), "Enter a valid date")
  .transform((v) => v || null);

export const signInSchema = z.object({
  email,
  password: z.string().min(1).max(200),
});
export const registerSchema = z.object({
  displayName: shortText(80).min(1, "Enter your name"),
  email,
  password,
});
export const forgotPasswordSchema = z.object({ email });
export const resetPasswordSchema = z
  .object({ token: z.string().trim().min(10).max(200), password, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { message: "Passwords do not match", path: ["confirm"] });
export const demoSignInSchema = z.object({ user: id });
export const mfaCodeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the six-digit code") });
export const setupSchema = z.object({
  condition: z.enum(["hypo", "hyper"]),
  timezone,
  dateOfBirth: optionalDate,
  language: z.enum(["en", "de"]).default("en"),
  clinic: shortText(120).default(""),
  contactPref: z.enum(["in_app", "email"]).default("in_app"),
  consent: z.literal(true),
});
export const profileSchema = z.object({
  displayName: shortText(80).min(1, "Enter your name"),
  condition: z.enum(["hypo", "hyper"]),
  timezone,
  dateOfBirth: optionalDate,
  language: z.enum(["en", "de"]).default("en"),
  clinic: shortText(120).default(""),
  contactPref: z.enum(["in_app", "email"]).default("in_app"),
});
export const doseSchema = z.object({ eventId: id, status: z.enum(["taken", "missed", "delayed", "skipped"]) });
const clockTime = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time");
export const medicationSchema = z.object({
  name: shortText(120).min(1, "Enter the medicine name"),
  doseValue: z.coerce.number().positive("Enter a dose above zero").max(100000),
  doseUnit: z.enum(["mcg", "mg", "g", "ml", "IU"]),
  instructions: shortText(300).default(""),
  times: z.array(clockTime).min(1, "Add at least one dose time").max(4),
});
export const grantSchema = z.object({
  clinician: id,
  days: z.coerce.number().int().min(1).max(90).default(7),
  labs: z.boolean().default(false),
  originalFiles: z.boolean().default(false),
  amend: z.boolean().default(false),
});
export const revokeSchema = z.object({ grantId: id });
export const inviteSchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(7),
  labs: z.boolean().default(false),
  originalFiles: z.boolean().default(false),
  amend: z.boolean().default(false),
});
export const inviteClaimSchema = z.object({ code: z.string().trim().min(4).max(40) });
export const inviteIdSchema = z.object({ inviteId: id });
export const renewSchema = z.object({ grantId: id, days: z.coerce.number().int().min(1).max(90).default(7) });
export const messageSchema = z.object({ patientId: id, body: shortText(2000).min(1, "Write a message") });
export const patientReplySchema = z.object({ clinicianId: id, body: shortText(2000).min(1, "Write a reply") });
export const clinicianReadSchema = z.object({ patientId: id });
export const grantRoleSchema = z.object({
  grantId: id,
  role: z.enum(["primary", "specialist", "other", "clinician"]),
});
export const appointmentSchema = z.object({
  clinician: z
    .union([z.literal(""), z.coerce.number().int().positive()])
    .transform((v) => (v === "" ? null : v)),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  time: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time"),
  note: shortText(500).default(""),
});
export const appointmentCompleteSchema = z.object({ appointmentId: id, note: shortText(2000).min(1, "Add a note") });
export const verifyClinicianSchema = z.object({ userId: id, licenseId: shortText(40).min(2, "Enter the registration number") });
export const reportSchema = z.object({ reportId: id });
export const labCorrectionSchema = z.object({
  reportId: id,
  code: shortText(40).min(1),
  value: shortText(40)
    .min(1)
    .refine((v) => Number.isFinite(Number(v)), "Enter a number"),
});
export const reviewSchema = z.object({ patientId: id });
export const clinicianNoteSchema = z.object({ patientId: id, note: shortText(2000).min(1) });
export const staffInviteSchema = z.object({
  displayName: shortText(80).min(1, "Enter a name"),
  email,
  title: shortText(80).default(""),
});
export const staffStatusSchema = z.object({ userId: id, status: z.enum(["active", "suspended"]) });
export const clinicAdminCreateSchema = z.object({
  displayName: shortText(80).min(1, "Enter a name"),
  email,
  clinicId: id,
});
/** Public form: a clinic asking to be onboarded. Nothing here is trusted or shown unescaped. */
export const accessRequestSchema = z.object({
  name: shortText(80).min(2, "Enter your name"),
  email,
  organisation: shortText(120).min(2, "Enter your clinic or hospital"),
  roleTitle: shortText(80).default(""),
  message: shortText(1000).default(""),
});
export const clinicSettingsSchema = z.object({ name: shortText(120).min(1, "Enter a clinic name"), timezone });

/** Device ingest. One shared key today; see the route for the shortcut note. */
export const sensorIngestSchema = z.object({
  patientId: id,
  value: z.coerce.number().finite().min(20, "Heart rate below 20 bpm is not plausible").max(250, "Heart rate above 250 bpm is not plausible"),
  unit: z.literal("bpm"),
  recordedAt: z.iso.datetime({ offset: true }),
  source: shortText(80).optional(),
});

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> | null {
  const r = schema.safeParse(value);
  return r.success ? r.data : null;
}
