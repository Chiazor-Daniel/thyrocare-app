import fs from "node:fs";
import { userFromRequest } from "@/lib/session";
import { decryptBytes } from "@/lib/crypto";
import { db, audit } from "@/lib/db";
import { canReadPatient } from "@/lib/access";
import type { LabFileRow } from "@/lib/types";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = userFromRequest(req);
  if (!u) return new Response("Sign in required", { status: 401 });
  const { id } = await params;
  const fileId = Number(id);
  if (!Number.isInteger(fileId)) return new Response("Not found", { status: 404 });

  const file = db
    .prepare(
      `SELECT f.*, r.patient_id FROM lab_files f JOIN lab_reports r ON r.id = f.report_id WHERE f.id = ?`
    )
    .get(fileId) as (LabFileRow & { patient_id: number }) | undefined;
  if (!file) return new Response("Not found", { status: 404 });

  const owner = u.role === "patient" && u.id === file.patient_id;
  const clinician = u.role === "clinician" && canReadPatient(u.id, file.patient_id, "original_files");
  if (!owner && !clinician) return new Response("Access denied", { status: 403 });
  if (!file.storage_path || !fs.existsSync(file.storage_path)) return new Response("File unavailable", { status: 404 });

  audit(u.id, file.patient_id, "lab_file.viewed", "lab_file", file.id, {
    role: u.role,
    scope: owner ? "owner" : "original_files",
  });

  let bytes: Buffer;
  try {
    bytes = decryptBytes(fs.readFileSync(file.storage_path));
  } catch {
    return new Response("File unavailable", { status: 500 });
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": file.mime || "application/octet-stream",
      "Content-Disposition": `inline; filename="${(file.filename || "lab-file").replace(/["\\\r\n]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // A sandbox CSP stops the browser's own PDF viewer, so it is applied to images only.
      ...(file.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
    },
  });
}
