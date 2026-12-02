import { GraphqlError, LibraryGraphqlTransport } from "../graphql/transport";
import { ProgressUpdateCapabilityDocument, type ProgressUpdateCapabilityQuery } from "../graphql/generated/graphql";
import type { ProgressBackend } from "./backendIdentity";

const capabilities = new Map<string, boolean>();

export async function supportsConditionalProgress(backend: ProgressBackend) {
  const key = JSON.stringify([backend.key, backend.libraryId]);
  const known = capabilities.get(key);
  if (known !== undefined) return known;
  const transport = new LibraryGraphqlTransport(backend.serverBaseUrl + "/api/graphql", {
    libraryId: backend.libraryId ?? null,
    signal: AbortSignal.timeout(5000),
  });
  try {
    const schema = await transport.request<ProgressUpdateCapabilityQuery>(ProgressUpdateCapabilityDocument);
    const supported = schema.__type?.inputFields?.some(({ name }) => name === "expectedProgress") ?? false;
    capabilities.set(key, supported);
    return supported;
  } catch (error) {
    if (error instanceof GraphqlError && error.response.errors?.some(({ message }) => /introspection.*(?:disabled|not allowed|not supported)/i.test(message))) {
      return false;
    }
    throw error;
  }
}

export function rejectedConditionalInput(backend: ProgressBackend, error: unknown) {
  if (!(error instanceof GraphqlError) || !error.response.errors?.length
    || !error.response.errors.every(({ message }) => /expectedProgress/i.test(message) && /not defined for input object type ["']?UpdateChapterInput/i.test(message))) return false;
  capabilities.delete(JSON.stringify([backend.key, backend.libraryId]));
  return true;
}
