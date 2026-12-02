import { GraphqlError, LibraryGraphqlTransport } from "../graphql/transport";
import { RuntimeInfoDocument, RuntimeVersionDocument, type RuntimeInfoQuery, type RuntimeVersionQuery } from "../graphql/generated/graphql";

export async function readRuntimeInfo(server: string, signal: AbortSignal) {
  const transport = new LibraryGraphqlTransport(`${server.replace(/\/+$/, "")}/api/graphql`, { libraryId: null });
  try {
    const { aboutServer } = await transport.request<RuntimeInfoQuery>({ document: RuntimeInfoDocument, signal });
    return { version: aboutServer.version, platform: aboutServer.platformInfo };
  } catch (error) {
    if (!(error instanceof GraphqlError) || !error.response.errors?.some(({ message }) =>
      /FieldUndefined|Cannot query field/i.test(message) && /\bplatformInfo\b/.test(message))) throw error;
    const { aboutServer } = await transport.request<RuntimeVersionQuery>({ document: RuntimeVersionDocument, signal });
    return { version: aboutServer.version, platform: undefined };
  }
}
