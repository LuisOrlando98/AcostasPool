import { describe, expect, it } from "vitest";
import { AUTO_GENERATED_JOB_MARKER } from "@/lib/jobs/materialize-marker";
import { cleanJobNote, isTechAuthoredNote } from "@/lib/jobs/tech-notes";

describe("cleanJobNote", () => {
  it("removes the automatic recurring marker and trims", () => {
    expect(cleanJobNote(`Gate code 1234\n${AUTO_GENERATED_JOB_MARKER}`)).toBe("Gate code 1234");
    expect(cleanJobNote(AUTO_GENERATED_JOB_MARKER)).toBe("");
    expect(cleanJobNote(null)).toBe("");
  });
});

describe("isTechAuthoredNote", () => {
  it("ignores the prefilled notes sent back unchanged", () => {
    const planNotes = `Gate code 1234\n${AUTO_GENERATED_JOB_MARKER}`;
    expect(isTechAuthoredNote(planNotes, planNotes)).toBe(false);
    expect(isTechAuthoredNote(`  ${planNotes}  `, planNotes)).toBe(false);
  });

  it("ignores a note that is only the automatic marker", () => {
    expect(isTechAuthoredNote(AUTO_GENERATED_JOB_MARKER, null)).toBe(false);
    expect(isTechAuthoredNote("   ", null)).toBe(false);
  });

  it("flags text the technician added or changed", () => {
    expect(isTechAuthoredNote("Pump is leaking", null)).toBe(true);
    expect(
      isTechAuthoredNote(
        `${AUTO_GENERATED_JOB_MARKER}\nPump is leaking`,
        AUTO_GENERATED_JOB_MARKER
      )
    ).toBe(true);
  });
});
