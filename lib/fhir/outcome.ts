/** FHIR R4 error surface: every failure is an OperationOutcome, never plain text. */

export type FhirIssue = {
  severity: "fatal" | "error" | "warning" | "information";
  code: string;
  diagnostics?: string;
  expression?: string[];
};

export const FHIR_HEADERS = {
  "Content-Type": "application/fhir+json; charset=utf-8",
  "Cache-Control": "private, no-store",
};

export function operationOutcome(issues: FhirIssue[]) {
  return { resourceType: "OperationOutcome", issue: issues };
}

export function fhirError(status: number, code: string, diagnostics: string, expression?: string[]) {
  const issues: FhirIssue[] = [{ severity: status >= 500 ? "fatal" : "error", code, diagnostics }];
  if (expression) issues[0].expression = expression;
  return Response.json(operationOutcome(issues), { status, headers: FHIR_HEADERS });
}
