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
  })
  .refine((d) => d.items.length > 0 || d.noneReported, { message: "Choose at least one symptom, or say none." });

export type CheckInInput = z.infer<typeof checkInSchema>;

export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(1).max(200),
});
export const demoSignInSchema = z.object({ user: id });
export const mfaCodeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the six-digit code") });
export const setupSchema = z.object({
  condition: z.enum(["hypo", "hyper"]),
  timezone: z.enum(["Africa/Lagos", "Europe/London", "America/New_York"]),
  consent: z.literal(true),
});
export const profileSchema = z.object({
  displayName: shortText(80).min(1, "Enter your name"),
  condition: z.enum(["hypo", "hyper"]),
  timezone: z.enum(["Africa/Lagos", "Europe/London", "America/New_York"]),
});
export const doseSchema = z.object({ eventId: id, status: z.enum(["taken", "missed", "delayed", "skipped"]) });
export const grantSchema = z.object({
  clinician: id,
  days: z.coerce.number().int().min(1).max(90).default(7),
  labs: z.boolean().default(false),
  originalFiles: z.boolean().default(false),
});
export const revokeSchema = z.object({ grantId: id });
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

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> | null {
  const r = schema.safeParse(value);
  return r.success ? r.data : null;
}
