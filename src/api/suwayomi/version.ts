export function parseSuwayomiVersion(value: string | null | undefined) {
  // Capabilities depend on the base build even on a vendor or preview server.
  const match = value?.match(/(?:^|v)(\d+)\.(\d+)\.(\d+)/i);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] as const : null;
}

export function parseStableRelease(value: string | null | undefined) {
  const match = typeof value === "string" && /^v?(\d{1,8})\.(\d{1,8})\.(\d{1,8})$/i.exec(value);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] as const : null;
}

export function compareSuwayomiVersions(left: string | null | undefined, right: string | null | undefined) {
  const a = parseStableRelease(left);
  const b = parseStableRelease(right);
  if (!a || !b) return null;
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}
