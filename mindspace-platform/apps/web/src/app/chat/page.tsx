"use client";

import * as React from "react";

import { SplitRagWorkspace } from "@/components/chat/SplitRagWorkspace";
import { WorkspaceShell } from "@/components/layout/WorkspaceShell";
import type { DataSourceMode } from "@/lib/api";

export default function ChatPage() {
  const [sourceMode, setSourceMode] = React.useState<DataSourceMode>("live");

  return (
    <WorkspaceShell sourceMode={sourceMode} subtitle="Citation-Backed Split-View RAG">
      <SplitRagWorkspace onSourceModeChange={setSourceMode} />
    </WorkspaceShell>
  );
}
