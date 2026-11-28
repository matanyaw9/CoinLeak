// spec 46 B: which new names the box in place refuses.

import { describe, expect, it } from "vitest";
import type { Profile } from "@shared/types";
import { nameProblem } from "./profiles-section";

const profile = (id: string, name: string): Profile => ({ id, name, file: `${id}.db`, demo: false });
const list = [profile("me", "Me"), profile("p2", "Dana")];

describe("renaming a profile", () => {
  it("refuses an empty name, spaces included", () => {
    expect(nameProblem("", list, "me")).toBe("empty");
    expect(nameProblem("   ", list, "me")).toBe("empty");
  });

  it("refuses another profile's name, whatever the case or outer spaces", () => {
    expect(nameProblem("Dana", list, "me")).toBe("taken");
    expect(nameProblem(" dana ", list, "me")).toBe("taken");
  });

  it("allows a free name, and a new case of the profile's own name", () => {
    expect(nameProblem("Business", list, "me")).toBeNull();
    expect(nameProblem("ME", list, "me")).toBeNull();
  });
});
