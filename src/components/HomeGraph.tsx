import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import * as THREE from "three";
import { forceRadial } from "d3-force-3d";
import { vaultGraph } from "../lib/vault-api";
import { listUtils } from "../lib/api";

// 3D force graph — loaded lazily (pulls in three + webgl only when needed).
const ForceGraph3D = lazy(() => import("react-force-graph-3d"));

const ROOT_ID = "__rockwell_root__";

// Placeholder — recently searched datasets (fake until wired to real history).
const RECENT_DATASETS = [
  {
    name: "Colorado jobs by region",
    when: "2h ago",
    path: "co_demography/CO_SDO_SR_JOBS",
  },
  {
    name: "ACT scores by state",
    when: "Yesterday",
    path: "act_scores/ACT_SCORES_BY_STATE",
  },
  {
    name: "SAT scores by state",
    when: "3d ago",
    path: "sat_scores/SAT_SCORES_BY_STATE",
  },
  {
    name: "Colorado population",
    when: "5d ago",
    path: "co_demography/CO_SDO_SR_POPEST",
  },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyLink = any;

/**
 * The logged-in landing: a zoomed-out 3D view of the whole vault graph with a
 * single large "R" hub node at the center that every node branches off of.
 * Separate from the Rockwell-page VaultGraph by design.
 */
export default function HomeGraph({ token }: { token: string | null }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const graphRef = useRef<any>(undefined);
  const idleTimer = useRef<number | undefined>(undefined);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [data, setData] = useState<{
    nodes: AnyNode[];
    links: AnyLink[];
  } | null>(null);
  const [err, setErr] = useState(false);
  const [utilCount, setUtilCount] = useState<number | null>(null);

  // Load the vault graph and inject the central R hub.
  useEffect(() => {
    let abort = false;
    vaultGraph(token)
      .then((j) => {
        if (abort) return;
        const nodes: AnyNode[] = (j.nodes as AnyNode[]).map((n) => ({ ...n }));
        const links: AnyLink[] = (j.edges as AnyLink[]).map((e) => ({
          source: e.source,
          target: e.target,
        }));
        nodes.unshift({ id: ROOT_ID, title: "Rockwell", root: true });
        // every real node also hangs off the hub (faint spokes) so nothing floats
        for (const n of nodes) {
          if (n.id !== ROOT_ID)
            links.push({ source: ROOT_ID, target: n.id, spoke: true });
        }
        setData({ nodes, links });
      })
      .catch(() => {
        if (!abort) setErr(true);
      });
    return () => {
      abort = true;
    };
  }, [token]);

  // Util count for the stat card.
  useEffect(() => {
    if (!token) return;
    listUtils(token)
      .then((u) => setUtilCount(u.length))
      .catch(() => {});
  }, [token]);

  // Track container size.
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ width: r.width, height: r.height });
    });
    ro.observe(el);
    const r = el.getBoundingClientRect();
    setSize({ width: r.width, height: r.height });
    return () => ro.disconnect();
  }, [el]);

  // Pin the hub at the origin and clamp zoom once the graph is ready.
  useEffect(() => {
    const fg = graphRef.current;
    if (!fg || !data) return;
    const root = data.nodes.find((n) => n.root);
    if (root) {
      root.fx = 0;
      root.fy = 0;
      root.fz = 0;
    }
    // spread nodes out from the hub so they're easier to see
    fg.d3Force("charge")?.strength(-240);
    fg.d3Force("link")?.distance((l: AnyLink) => (l.spoke ? 260 : 38));
    // hard buffer: pull every node out to a wide shell around the hub so there's
    // a clean gap between R and the surrounding nodes
    fg.d3Force("radial", forceRadial(290).strength(0.68));
    const ctrls = fg.controls?.();
    if (ctrls) {
      ctrls.minDistance = 160; // clamp zoom-in to the overview
      ctrls.maxDistance = 1100; // clamp zoom-out
      ctrls.enablePan = false; // rotate + zoom only; keep R centered
    }
    // cap pixel ratio on hi-DPI screens — big GPU win, no visible loss at this zoom
    fg.renderer?.()?.setPixelRatio?.(
      Math.min(window.devicePixelRatio || 1, 1.5),
    );
  }, [data, size]);

  const nodeThreeObject = (node: AnyNode) => {
    if (node.root) {
      const tex = new THREE.TextureLoader().load("/brand/rockwell_node.png");
      tex.anisotropy = 8;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        }),
      );
      sprite.scale.set(100, 100, 1); // large central hub, always billboarded to camera
      return sprite;
    }
    const r = 3.5 + Math.sqrt(node.degree || 1) * 1.4;
    return new THREE.Mesh(
      new THREE.SphereGeometry(r, 12, 12),
      new THREE.MeshBasicMaterial({
        color: node.scope === "user" ? "#2DB9B9" : "#15847c",
      }),
    );
  };

  if (err) {
    return (
      <div className="w-full bg-[#0C1118] px-4 sm:px-6 lg:px-8 py-6">
        <div
          className="w-full rounded-2xl border border-[#223041] flex items-center justify-center text-[#9FB0C0]"
          style={{ height: "calc(100vh - 230px)", background: "#0C1118" }}
        >
          Couldn&rsquo;t load your graph. Try refreshing.
        </div>
      </div>
    );
  }

  // Render on demand: wake the loop on interaction, idle back to paused ~1.5s after.
  const wake = () => {
    const fg = graphRef.current;
    fg?.resumeAnimation?.();
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => fg?.pauseAnimation?.(), 1500);
  };

  const nodeCount = data ? Math.max(0, data.nodes.length - 1) : 0;

  return (
    <div className="w-full bg-[#0C1118] px-4 sm:px-6 lg:px-8 py-6">
      <div
        ref={setEl}
        onPointerDown={wake}
        onPointerMove={wake}
        onWheel={wake}
        className="relative w-full rounded-2xl border border-[#223041] overflow-hidden"
        style={{ height: "calc(100vh - 230px)", background: "#0C1118" }}
      >
        <div className="absolute top-0 left-0 z-10 p-5 sm:p-7 pointer-events-none">
          <h1 className="text-2xl font-semibold text-white mb-4">Rockwell</h1>
          <div className="flex gap-3">
            <div
              className="rounded-xl border border-[#223041] bg-[#101826]/80 px-5 py-4 min-w-[140px]"
              style={{ backdropFilter: "blur(6px)" }}
            >
              <div className="text-3xl font-semibold text-[#2DB9B9] tabular-nums">
                {nodeCount}
              </div>
              <div className="text-xs text-[#9FB0C0] mt-1 uppercase tracking-wider">
                Connected nodes
              </div>
            </div>
            <div
              className="rounded-xl border border-[#223041] bg-[#101826]/80 px-5 py-4 min-w-[140px]"
              style={{ backdropFilter: "blur(6px)" }}
            >
              <div className="text-3xl font-semibold text-[#2DB9B9] tabular-nums">
                {utilCount ?? "—"}
              </div>
              <div className="text-xs text-[#9FB0C0] mt-1 uppercase tracking-wider">
                Utils created
              </div>
            </div>
          </div>
        </div>
        <div className="absolute top-0 right-0 z-10 p-5 sm:p-7 hidden md:block">
          <div
            className="rounded-xl border border-[#223041] bg-[#101826]/80 px-5 py-4 w-64"
            style={{ backdropFilter: "blur(6px)" }}
          >
            <div className="text-xs text-[#9FB0C0] uppercase tracking-wider mb-3">
              Recently searched
            </div>
            <div className="space-y-1">
              {RECENT_DATASETS.map((d) => (
                <Link
                  key={d.name}
                  to={`/data/${d.path}`}
                  className="flex items-center justify-between gap-3 -mx-2 px-2 py-1.5 rounded-lg hover:bg-[#19232F] transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2DB9B9] shrink-0" />
                    <span className="text-sm text-[#E8EEF4] truncate">
                      {d.name}
                    </span>
                  </span>
                  <span className="text-xs text-[#6A7888] shrink-0">
                    {d.when}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
        <Suspense
          fallback={
            <div
              className="w-full h-full flex items-center justify-center text-[#9FB0C0]"
              style={{ background: "#0C1118" }}
            >
              Loading your graph…
            </div>
          }
        >
          {data && size.width > 0 && (
            <ForceGraph3D
              ref={graphRef}
              width={size.width}
              height={size.height}
              graphData={data}
              backgroundColor="#0C1118"
              showNavInfo={false}
              nodeThreeObject={nodeThreeObject}
              nodeLabel={(n: AnyNode) =>
                n.root ? "Rockwell" : n.title || n.id
              }
              linkColor={(l: AnyLink) =>
                l.spoke ? "rgba(45,185,185,0.09)" : "rgba(201,179,106,0.34)"
              }
              linkWidth={(l: AnyLink) => (l.spoke ? 0.4 : 1)}
              enableNodeDrag={false}
              warmupTicks={0}
              cooldownTicks={180}
              onEngineStop={() => {
                const fg = graphRef.current;
                fg?.zoomToFit?.(600, 12);
                // nothing moves once locked — stop the render loop to idle at ~0 GPU
                setTimeout(() => fg?.pauseAnimation?.(), 1000);
              }}
              controlType="orbit"
              rendererConfig={{
                antialias: false,
                powerPreference: "high-performance",
              }}
            />
          )}
        </Suspense>
      </div>
    </div>
  );
}
