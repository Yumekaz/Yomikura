import { GraphqlError } from "../graphql/transport";

export type SourceProblem = {
  title: string;
  detail: string;
  owner: "source" | "network" | "server" | "app";
  kind: "dns" | "cloudflare" | "source-down" | "source-missing" | "access-denied" | "rate-limit" | "not-found" | "certificate" | "timeout" | "browser-runtime" | "app-network" | "unknown";
};

function getDiagnosticMessage(error: unknown): string {
  if (error instanceof GraphqlError) {
    const graphQlMessage = error.response.errors?.map((item) => item.message).join("; ");
    return graphQlMessage || error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "Unknown error";
}

export function classifySourceProblem(error: unknown): SourceProblem {
  const message = getDiagnosticMessage(error);
  const lower = message.toLowerCase();

  if (/\b(?:source not installed|missing source):? \d+\b/.test(lower)) {
    return {
      title: "This title’s source is missing",
      detail: "Suwayomi needs the original extension to load chapters from this source.",
      owner: "server",
      kind: "source-missing",
    };
  }

  if (lower.includes("certificate") || lower.includes("pkix") || lower.includes("ssl") || lower.includes("tls") || lower.includes("handshake")) {
    return {
      title: "The source certificate could not be verified",
      detail: "Suwayomi could not establish a trusted connection to this source. Check your system date, then try another source before changing certificate settings.",
      owner: "source",
      kind: "certificate",
    };
  }

  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("etimedout") || lower.includes("deadline exceeded")) {
    return {
      title: "The source took too long to respond",
      detail: "The source may be slow, rate-limiting requests, or temporarily unavailable. Wait briefly, then retry once.",
      owner: "network",
      kind: "timeout",
    };
  }

  if (lower.includes("429") || lower.includes("too many requests") || lower.includes("rate limit")) {
    return {
      title: "The source is rate-limiting requests",
      detail: "Wait a little before retrying, or use another source for now.",
      owner: "source",
      kind: "rate-limit",
    };
  }

  if (lower.includes("404") || lower.includes("not found") || lower.includes("no longer exists")) {
    return {
      title: "This source page was not found",
      detail: "The source may have changed its URL or removed this title.",
      owner: "source",
      kind: "not-found",
    };
  }

  if (lower.includes("non null type") && lower.includes("chapter")) {
    return {
      title: "This chapter is no longer available",
      detail: "The server could not find this chapter. Return to the title, refresh its chapter list, then choose the chapter again.",
      owner: "server",
      kind: "not-found",
    };
  }

  if (lower.includes("no such host") || lower.includes("dns") || lower.includes("unknownhost")) {
    return {
      title: "DNS or network failure",
      detail: "Your machine or Suwayomi server could not resolve the source host.",
      owner: "network",
      kind: "dns",
    };
  }

  if (lower.includes("cloudflare") || lower.includes("captcha") || lower.includes("ddos-guard")) {
    return {
      title: "Source protection blocked the request",
      detail: "This usually has to be solved in the upstream extension or server configuration.",
      owner: "source",
      kind: "cloudflare",
    };
  }

  if (lower.includes("401") || lower.includes("403") || lower.includes("451") || lower.includes("forbidden") || lower.includes("unauthorized")) {
    return {
      title: "The source denied this request",
      detail: "The source may require a browser, authentication, or a different network path.",
      owner: "source",
      kind: "access-denied",
    };
  }

  if (lower.includes("glprofile") || lower.includes("gluegen") || lower.includes("kcef")) {
    return {
      title: "Embedded browser runtime issue",
      detail: "This source needs Suwayomi's embedded browser path, which is failing on this machine.",
      owner: "server",
      kind: "browser-runtime",
    };
  }

  if (lower.includes("500") || lower.includes("502") || lower.includes("503") || lower.includes("504")) {
    return {
      title: "Source website is failing",
      detail: "Retry later or try another source for the same manga.",
      owner: "source",
      kind: "source-down",
    };
  }

  if (lower.includes("failed to fetch") || lower.includes("networkerror") || lower.includes("cors")) {
    return {
      title: "Your library couldn’t be reached",
      detail: "Your saved chapters and progress are still on this device. Reconnect your library, then try again.",
      owner: "app",
      kind: "app-network",
    };
  }

  return {
    title: "Source request failed",
    detail: "Suwayomi could not complete this request. Retry once, then try another installed source if it continues.",
    owner: "server",
    kind: "unknown",
  };
}

// UI code must never print upstream GraphQL, Java, or network stack traces.
// Keep the diagnostic extractor private and expose only recovery-oriented copy.
export function getErrorMessage(error: unknown): string {
  return classifySourceProblem(error).detail;
}

export function getSourceRecoveryHints(problem?: SourceProblem | null): string[] {
  if (!problem) {
    return [
      "Try the same title from another installed source.",
      "If several sources fail, check whether Suwayomi is still running.",
    ];
  }

  switch (problem.kind) {
    case "source-missing":
      return ["Open Extensions to check for the matching source.", "If it’s unavailable, look for the same title in another installed source."];
    case "dns":
      return [
        "Try another installed source for this title.",
        "If this is MangaDex, change Windows DNS to 1.1.1.1 or 8.8.8.8, flush DNS, then restart Suwayomi.",
      ];
    case "cloudflare":
      return [
        "Try another installed source first; many Cloudflare-protected sites are unstable from server clients.",
        "For this source specifically, enable a FlareSolverr or Byparr service in Suwayomi.",
      ];
    case "access-denied":
      return [
        "Try another installed source first; this source is refusing the current request.",
        "If it fails everywhere, check the extension's authentication, browser-runtime, or network configuration in Suwayomi.",
      ];
    case "certificate":
      return [
        "Try another installed source first; the source certificate may be broken or blocked by the server runtime.",
        "If every source fails, check the system date and Suwayomi logs before changing certificate settings.",
      ];
    case "timeout":
      return [
        "Retry once after a few seconds, then try another source for the same title.",
        "If this repeats across sources, check the server connection and network firewall.",
      ];
    case "rate-limit":
      return [
        "Wait briefly before retrying so the source can recover.",
        "Use another installed source instead of repeatedly refreshing the blocked source.",
      ];
    case "not-found":
      return [
        "Search the title again or try another installed source.",
        "The source may have changed its URL or removed the chapter.",
      ];
    case "browser-runtime":
      return [
        "Try another source; sources that need the embedded browser can fail because of local native runtime issues.",
        "If you need this source, run Suwayomi outside sandboxed tooling and check graphics/browser-runtime dependencies.",
      ];
    case "source-down":
      return [
        "Retry once, then try another source for the same title.",
        "This usually means the source website is temporarily broken or blocking requests.",
      ];
    case "app-network":
      return [
        "Reconnect your library in Connection settings.",
        "Read a saved chapter while your library is unavailable.",
      ];
    default:
      return [
        "Retry once, then try another installed source for the same title.",
        "If many unrelated sources fail, check Suwayomi logs and extension health.",
      ];
  }
}
