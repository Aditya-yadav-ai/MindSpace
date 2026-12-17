"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ExternalLink, GitFork, Globe, Tag, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fetchGraph, type DataSourceMode } from "@/lib/api";
import type { GraphEdgeData, GraphNodeData } from "@/lib/demo-fallback";
import { cn, safeExternalHref } from "@/lib/utils";

type CaptureNodePayload = {
  label: string;
  domain: string;
  topics: string[];
  summaryMarkdown: string;
  captureType: string;
  degree: number;
  highlighted: boolean;
};

type CaptureFlowNode = Node<CaptureNodePayload, "captureCard">;

function CaptureNodeCard({ data, selected }: NodeProps<CaptureFlowNode>) {
  return (
    <div
      className={cn(
        "w-64 rounded-2xl border bg-white p-3.5 text-left shadow-sm transition-all",
        selected
          ? "border-amber-600 ring-2 ring-amber-500/30 shadow-md"
          : data.highlighted
            ? "border-indigo-400"
            : "border-[#E8E4DD] opacity-90",
      )}
    >
      <Handle type="target" position={Position.Left} className="!bg-amber-600 !w-2.5 !h-2.5" />
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-[#78716C]">
        <span className="inline-flex items-center gap-1 font-medium">
          <Globe className="h-3 w-3" />
          {data.domain}
        </span>
        <Badge variant="indigo">{data.degree} links</Badge>
      </div>
      <div className="mb-2 line-clamp-2 text-xs font-semibold leading-snug text-[#1C1917]">
        {data.label}
      </div>
      <div className="flex flex-wrap gap-1">
        {data.topics.slice(0, 3).map((topic) => (
          <span
            key={topic}
            className="rounded-full bg-[#F2EFE9] px-2 py-0.5 text-[10px] font-medium text-[#44403C]"
          >
            #{topic}
          </span>
        ))}
      </div>
      <Handle type="source" position={Position.Right} className="!bg-amber-600 !w-2.5 !h-2.5" />
    </div>
  );
}

const NODE_TYPES = {
  captureCard: CaptureNodeCard,
};

export function KnowledgeGraphView({
  onSourceModeChange,
}: {
  onSourceModeChange?: (mode: DataSourceMode) => void;
}) {
  const [topicFilter, setTopicFilter] = React.useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);

  const graphQuery = useQuery({
    queryKey: ["knowledge-graph"],
    queryFn: async () => {
      const res = await fetchGraph();
      onSourceModeChange?.(res.sourceMode);
      return res;
    },
  });

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedNodeId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const rawNodes: GraphNodeData[] = graphQuery.data?.nodes ?? [];
  const rawEdges: GraphEdgeData[] = graphQuery.data?.edges ?? [];

  const allTopics = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of rawNodes) {
      for (const topic of node.topics ?? []) {
        counts.set(topic, (counts.get(topic) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([topic]) => topic);
  }, [rawNodes]);

  const degreeMap = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const edge of rawEdges) {
      map.set(edge.sourceCaptureId, (map.get(edge.sourceCaptureId) ?? 0) + 1);
      map.set(edge.targetCaptureId, (map.get(edge.targetCaptureId) ?? 0) + 1);
    }
    return map;
  }, [rawEdges]);

  const flowNodes: CaptureFlowNode[] = React.useMemo(() => {
    const cols = Math.max(2, Math.ceil(Math.sqrt(Math.max(1, rawNodes.length))));
    return rawNodes.map((n, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const matchesTopic = !topicFilter || (n.topics ?? []).includes(topicFilter);
      return {
        id: n.id,
        type: "captureCard",
        position: {
          x: 60 + col * 330,
          y: 60 + row * 190,
        },
        selected: selectedNodeId === n.id,
        data: {
          label: n.title,
          domain: n.domain,
          topics: n.topics ?? [],
          summaryMarkdown: n.summaryMarkdown ?? "Captured context indexed for hybrid retrieval.",
          captureType: n.captureType ?? "page",
          degree: degreeMap.get(n.id) ?? 0,
          highlighted: matchesTopic,
        },
      };
    });
  }, [rawNodes, degreeMap, topicFilter, selectedNodeId]);

  const flowEdges: Edge[] = React.useMemo(
    () =>
      rawEdges.map((edge) => {
        const edgeLabel =
          edge.sharedTopic ||
          edge.relationReason ||
          `sim ${Math.round((edge.similarityScore ?? 0.78) * 100)}%`;
        return {
          id: edge.id,
          source: edge.sourceCaptureId,
          target: edge.targetCaptureId,
          label: `#${edgeLabel}`,
          animated: Boolean(
            selectedNodeId &&
              (edge.sourceCaptureId === selectedNodeId || edge.targetCaptureId === selectedNodeId),
          ),
          markerEnd: { type: MarkerType.ArrowClosed, color: "#D97706" },
          style: {
            stroke:
              selectedNodeId &&
              (edge.sourceCaptureId === selectedNodeId || edge.targetCaptureId === selectedNodeId)
                ? "#D97706"
                : "#C7BFB3",
            strokeWidth: 2,
          },
          labelStyle: { fontSize: 10, fill: "#57534E", fontWeight: 600 },
          labelBgStyle: { fill: "#FAF8F5", fillOpacity: 0.9 },
        };
      }),
    [rawEdges, selectedNodeId],
  );

  const inspectedNode = React.useMemo(
    () => rawNodes.find((n) => n.id === selectedNodeId) ?? null,
    [rawNodes, selectedNodeId],
  );

  const connectedEdges = React.useMemo(
    () =>
      inspectedNode
        ? rawEdges.filter(
            (e) =>
              e.sourceCaptureId === inspectedNode.id || e.targetCaptureId === inspectedNode.id,
          )
        : [],
    [inspectedNode, rawEdges],
  );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <GitFork className="h-4 w-4 text-amber-600" />
                <span>Semantic Knowledge Graph</span>
              </CardTitle>
              <CardDescription>
                Topic clusters and cross-capture links from <code>GET /v1/graph</code>. Click any
                node to inspect details.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant={topicFilter === null ? "default" : "outline"}
                size="sm"
                onClick={() => setTopicFilter(null)}
              >
                All Topics ({rawNodes.length})
              </Button>
              {allTopics.map((topic) => (
                <Button
                  key={topic}
                  variant={topicFilter === topic ? "default" : "outline"}
                  size="sm"
                  onClick={() => setTopicFilter(topicFilter === topic ? null : topic)}
                >
                  #{topic}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div
          className={cn(
            "h-[560px] overflow-hidden rounded-2xl border border-[#E8E4DD] bg-white shadow-xs",
            inspectedNode ? "lg:col-span-8" : "lg:col-span-12",
          )}
        >
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            onNodeClick={(_event, node) => setSelectedNodeId(node.id)}
            fitView
            fitViewOptions={{ padding: 0.25 }}
          >
            <Background color="#E8E4DD" gap={20} />
            <Controls />
            <MiniMap
              nodeColor="#D97706"
              maskColor="rgba(250, 248, 245, 0.75)"
              className="!rounded-xl !border !border-[#E8E4DD]"
            />
          </ReactFlow>
        </div>

        {inspectedNode && (
          <Card className="lg:col-span-4 flex flex-col justify-between">
            <div>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge variant="indigo" className="mb-2">
                      {inspectedNode.domain}
                    </Badge>
                    <CardTitle className="text-base">{inspectedNode.title}</CardTitle>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Close node inspector"
                    onClick={() => setSelectedNodeId(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="flex flex-col gap-4">
                <div>
                  <div className="mb-1 text-xs font-semibold text-[#78716C]">Summary</div>
                  <p className="text-xs leading-relaxed text-[#44403C]">
                    {inspectedNode.summaryMarkdown ||
                      "Indexed capture chunk available for BM25 + pgvector hybrid search."}
                  </p>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-[#78716C]">
                    <Tag className="h-3.5 w-3.5" />
                    <span>Topic Clusters</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(inspectedNode.topics ?? []).map((t) => (
                      <Badge key={t} variant="warning">
                        #{t}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-semibold text-[#78716C]">
                    Connected Captures ({connectedEdges.length})
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {connectedEdges.map((edge) => {
                      const peerId =
                        edge.sourceCaptureId === inspectedNode.id
                          ? edge.targetCaptureId
                          : edge.sourceCaptureId;
                      const peer = rawNodes.find((n) => n.id === peerId);
                      return (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => setSelectedNodeId(peerId)}
                          className="flex items-center justify-between rounded-xl border border-[#E8E4DD] bg-[#FAF8F5] px-3 py-2 text-left text-xs hover:bg-[#F2EFE9] cursor-pointer"
                        >
                          <span className="line-clamp-1 font-medium text-[#1C1917]">
                            {peer?.title ?? peerId}
                          </span>
                          <Badge variant="default">
                            #{edge.sharedTopic || edge.relationReason || "related"}
                          </Badge>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </CardContent>
            </div>

            {safeExternalHref(inspectedNode.url) && (
              <div className="border-t border-[#E8E4DD] p-4">
                <a
                  href={safeExternalHref(inspectedNode.url) || "#"}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E8E4DD] bg-[#FAF8F5] px-4 py-2 text-xs font-medium text-[#1C1917] hover:bg-[#F2EFE9]"
                >
                  <span>Open Original Source</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
