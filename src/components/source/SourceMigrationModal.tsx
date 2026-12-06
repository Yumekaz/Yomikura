import { lazy, Suspense } from "react";
import type { SourceMigrationModalProps } from "./SourceMigrationDialog";

const SourceMigrationDialog = lazy(() => import("./SourceMigrationDialog"));

export function SourceMigrationModal(props: SourceMigrationModalProps) {
  if (!props.isOpen) return null;
  return <Suspense fallback={<p role="status">Opening source migration…</p>}>
    <SourceMigrationDialog {...props} />
  </Suspense>;
}
