// Unit tests for applications fields.
import { describe, expect, it } from "vitest";
import {
  APPLICATION_SECTIONS,
  LEGACY_EMERGENCY_FIELDS,
  LEGACY_REFERENCE_FIELDS,
  missingRequiredAnswers,
  requiredAnswersError,
  formatAnswer,
  legacyReferenceAnswers,
} from "./applications-fields";

describe("application questionnaire definition", () => {
  const fields = APPLICATION_SECTIONS.flatMap((s) => s.fields);

  it("has no references section or reference fields", () => {
    expect(APPLICATION_SECTIONS.some((s) => s.id === "references")).toBe(false);
    expect(fields.some((f) => /Ref[A-Z]/.test(f.key))).toBe(false);
    expect(fields.some((f) => /reference/i.test(f.label))).toBe(false);
  });

  it("has no emergency contact section or fields", () => {
    expect(APPLICATION_SECTIONS.some((s) => s.id === "emergency")).toBe(false);
    expect(fields.some((f) => /^emergency/.test(f.key))).toBe(false);
    expect(LEGACY_EMERGENCY_FIELDS).toHaveLength(3);
  });

  const REQUIRED = ["dob", "address", "city", "state", "zip", "phone", "enrollmentType"];
  const full = Object.fromEntries(REQUIRED.map((k) => [k, "x"]));

  it("requires exactly the owner's set", () => {
    expect(fields.filter((f) => f.required).map((f) => f.key).sort()).toEqual([...REQUIRED].sort());
  });

  it("accepts the required set alone and rejects each missing one", () => {
    expect(missingRequiredAnswers(full)).toEqual([]);
    expect(requiredAnswersError(full)).toBeNull();
    for (const k of REQUIRED) {
      const a = { ...full, [k]: "  " };
      expect(missingRequiredAnswers(a).map((f) => f.key)).toEqual([k]);
      expect(requiredAnswersError(a)).toBeTruthy();
    }
  });

  it("formats empty and malformed answers as Not provided", () => {
    for (const f of fields) {
      expect(formatAnswer(f, undefined)).toBe("Not provided");
      expect(formatAnswer(f, null)).toBe("Not provided");
      expect(formatAnswer(f, 42)).toBe("Not provided");
    }
  });

  it("finds legacy reference answers only when present", () => {
    expect(legacyReferenceAnswers({})).toEqual([]);
    const found = legacyReferenceAnswers({ pastoralRefName: "Pastor Bob", personalRefEmail: " " });
    expect(found.map((x) => x.field.key)).toEqual(["pastoralRefName"]);
    expect(LEGACY_REFERENCE_FIELDS).toHaveLength(8);
  });
});
