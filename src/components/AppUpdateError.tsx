import type { updateFailure } from "../utils/updateFailure";

export function AppUpdateError({ error }: { error: ReturnType<typeof updateFailure> }) {
  return <div className="text-xs leading-normal text-red-300" role="alert">
    <p>{error.message}</p>
    <a className="underline" href="https://github.com/Yumekaz/Yomikura/releases/latest" target="_blank" rel="noopener noreferrer">Open official release page</a>
    <details className="mt-2"><summary>Technical details</summary><pre className="whitespace-pre-wrap break-all">{error.details}</pre></details>
  </div>;
}
