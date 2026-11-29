import { describe, expect, it } from "vitest";
import { classifySourceProblem, getErrorMessage, getSourceRecoveryHints } from "./errors";

describe("classifySourceProblem", () => {
  it.each([
    ["HTTP 429 too many requests", "rate-limit"],
    ["HTTP 404 not found", "not-found"],
    ["PKIX path building failed: certificate_unknown", "certificate"],
    ["request timed out after 30 seconds", "timeout"],
    ["HTTP 403 forbidden", "access-denied"],
    ["HTTP 500 internal server error", "source-down"],
    ["HTTP 503 service unavailable", "source-down"],
    ["Exception while fetching data (/fetchChapterPages): Source not installed: 4176279093936321841", "source-missing"],
  ])("maps %s to %s", (message, kind) => {
    expect(classifySourceProblem(new Error(message)).kind).toBe(kind);
  });

  it("gives a recovery plan even for an unknown source error", () => {
    const problem = classifySourceProblem(new Error("extension returned malformed data"));
    expect(problem.title).toBe("Source request failed");
    expect(getSourceRecoveryHints(problem)).toHaveLength(2);
  });

  it("hides GraphQL chapter internals behind a useful recovery message", () => {
    const problem = classifySourceProblem(new Error("The field at path '/chapter' was declared as a non null type"));
    expect(problem.title).toBe("This chapter is no longer available");
    expect(problem.detail).not.toContain("non null type");
  });

  it("does not render certificate stack traces to readers", () => {
    const problem = classifySourceProblem(new Error("PKIX path building failed: javax.net.ssl.SSLHandshakeException"));
    expect(problem.detail).not.toContain("PKIX");
    expect(problem.detail).not.toContain("SSLHandshakeException");
  });

  it("never returns raw upstream diagnostics from the UI error helper", () => {
    const detail = getErrorMessage(new Error("java.lang.IllegalStateException: private backend path"));
    expect(detail).not.toContain("IllegalStateException");
    expect(detail).not.toContain("private backend path");
  });
  it("explains unavailable libraries without a hard-coded development address", () => {
    const problem = classifySourceProblem(new TypeError("Failed to fetch"));
    expect(problem.title).toBe("Your library couldn’t be reached");
    expect(problem.detail).toContain("saved chapters");
    expect(getSourceRecoveryHints(problem).join(" ")).not.toMatch(/127\.0\.0\.1|CORS|localhost/);
  });
});
