import { describe, expect, it } from "vitest";
import { compareSuwayomiVersions, parseSuwayomiVersion } from "./version";

describe("Suwayomi versions", () => {
  it("parses stable and preview tags", () => {
    expect(parseSuwayomiVersion("v2.3.2243")).toEqual([2, 3, 2243]);
    expect(parseSuwayomiVersion("2.3.2232")).toEqual([2, 3, 2232]);
  });

  it("does not call an older stable build an update", () => {
    expect(compareSuwayomiVersions("2.3.2232", "2.3.2243")).toBe(-1);
    expect(compareSuwayomiVersions("2.3.2243", "2.3.2232")).toBe(1);
  });
});

it("compares complete stable tags only",()=>{
  expect(compareSuwayomiVersions("2.4.2373","v2.4.2373")).toBe(0);
  expect(compareSuwayomiVersions("2.10.1","v2.9.100")).toBe(1);
  for(const tag of ["v2.4.1-dev","build v2.4.1","2.3.2243-preview","v2.4.2.8","v2.4",null])
    expect(compareSuwayomiVersions("2.4.2373",tag)).toBeNull();
});
