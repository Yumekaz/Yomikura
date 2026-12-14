import { createGraphqlClient } from "../graphql/client";
import { validateServerBaseUrl } from "../../config/server";
import { establishLibraryIdentity, readLibraryIdentity } from "./libraryIdentity";
import { rememberLibrary } from "./librarySession";
import { pendingLibraryRestore } from "./restoreIdentity";
import { assertManagedEngineSession, movingManagedLibrary, retiredManagedLibrary } from "./managedLibraryLocations";

export class SuwayomiConnectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SuwayomiConnectionError";
  }
}

/** Check an address without establishing or remembering a library identity. */
export async function probeServerConnection(baseUrl: string): Promise<string> {
  const validation = validateServerBaseUrl(baseUrl);
  if (!validation.valid) throw new SuwayomiConnectionError(validation.message);
  const address = validation.normalizedUrl;
  await assertManagedEngineSession(address);
  const sdk = createGraphqlClient(`${address}/api/graphql`, { signal: AbortSignal.timeout(5000), redirect:"error" }, "live");
  const data = await sdk.ConnectionTest({});
  if (data?.aboutServer?.name !== "Suwayomi-Server" || !data.aboutServer.version?.trim()) throw new SuwayomiConnectionError("The address did not return a Suwayomi response.");
  return address;
}

type ProbeOptions = { current?: () => boolean; seconds?: number; retry?: boolean };
export async function testServerConnection(baseUrl: string, expectedLibraryId?: string, options: ProbeOptions = {}): Promise<boolean> {
  const validation = validateServerBaseUrl(baseUrl);
  if (!validation.valid) {
    throw new SuwayomiConnectionError(validation.message);
  }

  const cleanUrl = validation.normalizedUrl;
  const endpoint = `${cleanUrl}/api/graphql`;

  try {
    await assertManagedEngineSession(cleanUrl);
    const check = () => {
      if (options.current && !options.current()) throw new SuwayomiConnectionError("The selected connection changed.");
    };
    const timeout = [5,10,20,30].includes(options.seconds ?? 0) ? options.seconds! * 1000 : 5000;
    // Only reads may consume the retry. Marker creation is always a single write.
    let mayRetry = options.retry === true && !expectedLibraryId;
    const read = async <T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> => {
      for (;;) {
        check();
        const signal = AbortSignal.timeout(timeout);
        try {
          const value = await operation(signal);
          signal.throwIfAborted();
          check();
          return value;
        } catch (error: any) {
          check();
          const transient = signal.aborted || error instanceof TypeError || [502,503,504].includes(error?.response?.status);
          if (!mayRetry || !transient) {
            signal.throwIfAborted();
            throw error;
          }
          mayRetry = false;
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
    };
    const data = await read(signal => createGraphqlClient(endpoint, {signal}, "live").ConnectionTest({}));
    const readMarker = () => read(signal => readLibraryIdentity(cleanUrl, signal));

    // Identity verification below still has to succeed before connecting.
    if (data?.__typename === "Query" && (!data.aboutServer || data.aboutServer.name === "Suwayomi-Server")) {
      if (pendingLibraryRestore(cleanUrl)) throw new SuwayomiConnectionError("A restore needs confirmation. Open Backups to check its status; device updates remain paused.");
      if (movingManagedLibrary(cleanUrl)) throw new SuwayomiConnectionError("Device data is still being moved for this local library. Let the managed library finish starting.");
      // An explicit connection establishes the current marker. Mutations only verify it.
      const identity = expectedLibraryId ? await readMarker() : await establishLibraryIdentity(cleanUrl, check, readMarker);
      check();
      if (!identity || expectedLibraryId && identity.marker !== expectedLibraryId) {
        throw new SuwayomiConnectionError("The local library identity changed while it was starting. Retry with the original library folder.");
      }
      if (retiredManagedLibrary(cleanUrl, identity.marker)) throw new SuwayomiConnectionError("This local library has moved. Open its managed profile to connect to the new address.");
      rememberLibrary(cleanUrl, identity);
      return true;
    }

    throw new SuwayomiConnectionError("Server returned unexpected GraphQL response.");
  } catch (error: any) {
    if (error instanceof SuwayomiConnectionError) {
      throw error;
    }
    
    // Handle graphql-request specific errors or generic fetch errors
    const message = error.message || String(error);
    if (error.response?.status === 401 || /(?:^|: )Unauthorized$/im.test(message))
      throw new SuwayomiConnectionError("Sign in to the selected library in Connection settings.");
    if (error.response?.status === 403) throw new SuwayomiConnectionError("The server declined access. Check your library permissions.");
    if (error.response) throw new SuwayomiConnectionError("The server could not verify this library (HTTP " + error.response.status + "). Check the address and access mode.");

    if (message.includes("TimeoutError") || error.name === "TimeoutError") {
      throw new SuwayomiConnectionError("Connection timed out. Server is unreachable.");
    }
    if (message.includes("Failed to fetch") || message.includes("NetworkError") || message.includes("ECONNREFUSED")) {
      throw new SuwayomiConnectionError("Network error or CORS issue. Please check the URL and ensure the server is running.");
    }


    throw new SuwayomiConnectionError(`Connection failed: ${message}`);
  }
}
