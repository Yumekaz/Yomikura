type ExtensionSnapshot = {
  pkgName: string;
  isInstalled: boolean;
  hasUpdate: boolean;
  versionName: string;
  versionCodeLong?: unknown;
  extensionStore?: { indexUrl: string } | null;
};

type ExtensionSdk = {
  GetExtensionState?(variables: { pkgName: string }, headers?: undefined, signal?: AbortSignal): Promise<{ extension: ExtensionSnapshot }>;
  GetExtensions(variables?: {}, headers?: undefined, signal?: AbortSignal): Promise<{ extensions?: { nodes?: Array<ExtensionSnapshot | null>; pageInfo?: { hasNextPage: boolean } } }>;
  ToggleExtensionInstall(input: {
    input: { id: string; patch: { install?: boolean; uninstall?: boolean; update?: boolean } };
  }, headers?: undefined, signal?: AbortSignal): Promise<unknown>;
};
type Action = "install" | "uninstall" | "update";

export type VerifiedExtensionResult = {
  extension: ExtensionSnapshot | null;
  outcome: "changed" | "unchanged" | "recovered";
};

export class ExtensionVerificationError extends Error {}
function checkPermission(error: unknown) {
  if (error instanceof ExtensionVerificationError) throw error;
  const response = (error as { response?: { status?: number; errors?: { message?: string }[] } })?.response;
  const denied = (pattern: RegExp) => response?.errors?.some(e => pattern.test(e.message ?? ""));
  const unauthorized = response?.status === 401 || denied(/\b(unauthorized|unauthenticated)\b/i);
  if (unauthorized || response?.status === 403 || denied(/\b(forbidden|permission denied|access denied)\b/i)) {
    throw new ExtensionVerificationError(unauthorized
      ? "Sign in to this server before managing extensions. Refresh the catalogue to check the installed version."
      : "The server denied access. Check your extension permissions and refresh the catalogue.");
  }
}
const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function versionCode(extension: ExtensionSnapshot) {
  const value = extension.versionCodeLong;
  if (typeof value === "string" && /^\d{1,19}$/.test(value)) return BigInt(value);
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
}

async function readExtension(sdk: ExtensionSdk, pkgName: string, allowMissing = false) {
  if (sdk.GetExtensionState) {
    try {
      const extension = (await sdk.GetExtensionState({ pkgName }, undefined, AbortSignal.timeout(5000))).extension;
      if (extension?.pkgName !== pkgName) throw new Error("Missing extension state");
      return extension;
    } catch (error) {
      checkPermission(error);
      if (!allowMissing) throw error;
      // Uninstalling an obsolete or externally installed package can remove
      // the row. A complete catalogue is the evidence for that absence.
    }
  }
  const { extensions } = await sdk.GetExtensions({}, undefined, AbortSignal.timeout(5000));
  if (!extensions?.nodes || extensions.pageInfo?.hasNextPage) throw new Error("Incomplete extension state");
  return extensions.nodes.find((extension) => extension?.pkgName === pkgName) ?? null;
}

export async function performVerifiedExtensionAction(
  sdk: ExtensionSdk, pkgName: string, action: Action,
  options?: { pause?: (milliseconds: number) => Promise<unknown>; isCurrent?: () => boolean },
): Promise<VerifiedExtensionResult> {
  const pause = options?.pause ?? wait;
  const check = () => {
    if (options?.isCurrent?.() === false) throw new ExtensionVerificationError("The selected library changed. Reopen Extensions to review its installed packages.");
  };
  check();
  const before = await readExtension(sdk, pkgName, action === "uninstall").catch(error => {
    checkPermission(error);
    throw new ExtensionVerificationError("The installed state could not be read. Refresh the catalogue and retry.");
  });
  check();
  if (action === "update" && !before?.isInstalled) throw new ExtensionVerificationError("This extension is unavailable. Review its store before installing it.");
  if (action === "update" && !before?.hasUpdate || action === "install" && before?.isInstalled || action === "uninstall" && !before?.isInstalled) {
    return { extension: before, outcome: "unchanged" };
  }
  const originalVersion = before ? versionCode(before) : undefined;
  if (action === "update" && originalVersion === undefined) {
    throw new ExtensionVerificationError("Suwayomi did not provide the installed version. Refresh the catalogue before updating.");
  }
  const store = before?.extensionStore?.indexUrl;
  const sameStore = (extension: ExtensionSnapshot) => !store || extension.extensionStore?.indexUrl === store;
  const toggle = async (operation: Action) => {
    check();
    await sdk.ToggleExtensionInstall({ input: { id: pkgName, patch: { [operation]: true } } }, undefined, AbortSignal.timeout(60000))
      .catch(checkPermission); // Reconcile interrupted responses, never retry a denied operation.
  };
  const verify = async (matches: (extension: ExtensionSnapshot | null) => boolean) => {
    let last: ExtensionSnapshot | null | undefined;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      check();
      last = await readExtension(sdk, pkgName, action === "uninstall").catch(error => { checkPermission(error); return undefined; });
      check();
      if (last !== undefined && matches(last)) return { confirmed: true, last };
      if (attempt < 5) await pause(650 * (attempt + 1));
    }
    return { confirmed: false, last };
  };
  const installed = (extension: ExtensionSnapshot | null) => !!extension?.isInstalled && sameStore(extension);
  await toggle(action);
  const { confirmed, last } = await verify((extension) => {
    if (action === "uninstall") return !extension?.isInstalled;
    if (!extension || !installed(extension)) return false;
    if (action === "install") return true;
    const currentVersion = versionCode(extension);
    return currentVersion !== undefined && originalVersion !== undefined && currentVersion > originalVersion;
  });
  if (confirmed) return { extension: last ?? null, outcome: "changed" };

  // Older Suwayomi can remove the installed copy during a failed update. Only
  // try recovery when the latest read still identifies the original store.
  if (action === "update" && last && !last.isInstalled && store && sameStore(last)) {
    await toggle("install");
    const recovery = await verify(installed);
    if (recovery.confirmed) return { extension: recovery.last ?? null, outcome: "recovered" };
  }
  if (last?.isInstalled && sameStore(last) && action === "update") {
    throw new ExtensionVerificationError(`Update could not be verified. Installed version ${last.versionName} is still available.`);
  }
  throw new ExtensionVerificationError("Suwayomi did not confirm the requested package state. Refresh Extensions to review it before retrying.");
}
