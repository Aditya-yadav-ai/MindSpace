"use client";

import * as React from "react";

import { KnowledgeGraphView } from "@/components/graph/KnowledgeGraphView";
import { WorkspaceShell } from "@/components/layout/WorkspaceShell";
import type { DataSourceMode } from "@/lib/api";

export default function GraphPage() {
  const [sourceMode, setSourceMode] = React.useState<DataSourceMode>("live");

  return (
    <WorkspaceShell sourceMode={sourceMode} subtitle="Semantic Knowledge Graph">
      <KnowledgeGraphView onSourceModeChange={setSourceMode} />
    </WorkspaceShell>
  );
}
