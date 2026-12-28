'use client';

import { bindingAt, bindingTarget, resolveConnectors } from '@/lib/canvas/connectors';
import { flipPatches, styleOf, type FlipAxis } from '@/lib/canvas/flip';
import {
  Check,
  Cloud,
  CloudOff,
  Contrast,
  Download,
  History,
  Keyboard,
  LayoutTemplate,
  Loader2,
  Magnet,
  Palette,
  PenLine,
  Shapes,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { CanvasShape, CanvasShapePatch } from '@collabdocs/crdt';
import { WS_CLOSE_CODE, canEditRole, type Role } from '@collabdocs/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { parseClipboard, serializeShapes } from '@/lib/canvas/clipboard';
import {
  buildEraserTrailPath,
  buildLaserPath,
  ERASER_TRAIL_MS,
  LASER_TRAIL_MS,
  type EraserPoint,
} from '@/lib/canvas/eraserTrail';
import {
  boardBackground,
  copyCanvasAsPng,
  exportCanvasAsJson,
  exportCanvasToPng,
  exportCanvasToSvg,
} from '@/lib/canvas/export';
import {
  alignRects,
  boxBounds,
  boxCenter,
  boxFromWorldPoints,
  computeSnap,
  distributeRects,
  fitViewport,
  HANDLE_CURSORS,
  MAX_ZOOM,
  MIN_ZOOM,
  pointInShape,
  rectFromPoints,
  rectsIntersect,
  resizeFromHandle,
  screenToWorld,
  simplifyPath,
  snapAngle,
  snapValue,
  transformBox,
  unionRects,
  worldPoints,
  worldToScreen,
  zoomAt,
  type AlignMode,
  type Guide,
  type HandleId,
  type Rect,
  type Vec,
  type Viewport,
} from '@/lib/canvas/geometry';
import { TEXT_PADDING } from '@/lib/canvas/textMetrics';
import { recognizeShape } from '@/lib/canvas/recognize';
import {
  insideClosedPath,
  lassoHits,
  parseEmbed,
  withFrameChildren,
  withGroups,
} from '@/lib/canvas/tools';
import { hitHandle, selectionFrame, type HandleSpec } from '@/lib/canvas/handles';
import { applyChanges, diffSnapshots, HistoryStack, snapshotShapes } from '@/lib/canvas/history';
import {
  ASSET_BY_ID,
  DND_ASSET,
  DND_TEMPLATE,
  TEMPLATES,
  placeSpecs,
  type LibrarySpec,
} from '@/lib/canvas/library';
import {
  blankShape,
  resolveColors,
  DEFAULT_STYLE,
  FILL_SWATCHES,
  pickRandomStyleColors,
  type DrawStyle,
} from '@/lib/canvas/style';
import type {
  CanvasCollabClient,
  CanvasPresenceUser,
  ReorderMode,
  ShapeSpec,
} from '@/lib/collab/canvasClient';
import type { CollabStatus } from '@/lib/collab/provider';
import { DiagramDialog } from '../DiagramDialog';
import { HistoryDrawer } from '../HistoryDrawer';
import { buildDiagram } from '@/lib/canvas/diagram';
import { ShareDialog } from '../ShareDialog';
import { useTheme } from '../ThemeProvider';
import { useToast } from '../ToastProvider';
import { TopBarActionsPortal } from '../TopBar';
import { Avatar, Button, IconButton, Menu, MenuContent, MenuItem, MenuTrigger } from '../ui';
import { CanvasContextMenu } from './CanvasContextMenu';
import { FloatingToolbar } from './FloatingToolbar';
import { EmbedDialog } from './EmbedDialog';
import { EmbedLayer } from './EmbedLayer';
import { LeftRail, LibraryPanel, type LeftTab } from './LibraryPanel';
import { Overlay } from './Overlay';
import { PropertiesPanel } from './PropertiesPanel';
import { RenderEnvContext, ShapeView, StageDefs, rememberLocalPreview } from './ShapeView';
import { ShortcutsDialog } from './ShortcutsDialog';
import { ZoomControls } from './ZoomControls';
import { TextEditor } from './TextEditor';
import {
  DEFAULT_SETTINGS,
  GRID_SIZE,
  SNAP_SIZE,
  TOOL_BY_KEY,
  TOOLS,
  type BoardMode,
  type CanvasSettings,
  type Tool,
} from './types';
import {
  DEFAULT_SIZE,
  boundsOf,
  dragBox,
  fitTextHeight,
  textBox,
  isTypingTarget,
  normalizeAngle,
  pickGridStep,
  readImageSize,
  specFor,
  specFromShape,
} from './workspaceHelpers';

const SETTINGS_KEY = 'collabdocs-canvas-settings';
const VIEWPORT_KEY = 'collabdocs-canvas-viewport:';
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
type ImageMime = (typeof IMAGE_MIMES)[number];

const TEXTUAL_KINDS = new Set([
  'rect',
  'ellipse',
  'diamond',
  'sticky',
  'text',
  'shape',
  'frame',
  'arrow',
  'line',
]);
const CREATE_TOOLS = new Set<Tool>(['rect', 'ellipse', 'diamond', 'sticky', 'text', 'frame']);
type BoxKind = 'rect' | 'ellipse' | 'diamond' | 'sticky' | 'text' | 'frame';

type Interaction =
  | { type: 'pan'; start: Vec; vp: Viewport }
  | {
      type: 'move';
      ids: string[];
      startWorld: Vec;
      startScreen: Vec;
      orig: Map<string, Vec>;
      bounds: Rect;
      moved: boolean;
      tx: Map<string, CanvasShape>;
      others: Rect[];
      narrowTo: string | null;
    }
  | {
      type: 'resize';
      id: string;
      handle: HandleId;
      orig: CanvasShape;
      tx: Map<string, CanvasShape>;
    }
  | {
      type: 'resizeGroup';
      ids: string[];
      handle: HandleId;
      bounds: Rect;
      orig: Map<string, CanvasShape>;
      tx: Map<string, CanvasShape>;
    }
  | {
      type: 'rotate';
      id: string;
      center: Vec;
      startAngle: number;
      orig: CanvasShape;
      tx: Map<string, CanvasShape>;
    }
  | {
      type: 'vertex';
      id: string;
      index: number;
      /** Set while a midpoint is being dragged out; holds where the drag began. */
      insertAt?: Vec;
      orig: CanvasShape;
      tx: Map<string, CanvasShape>;
    }
  | { type: 'marquee'; start: Vec; additive: boolean; base: string[] }
  | { type: 'create'; tool: Tool; start: Vec; startScreen: Vec }
  | { type: 'line'; tool: 'line' | 'arrow'; start: Vec; startScreen: Vec; end: Vec }
  | { type: 'draw'; points: Vec[]; magic: boolean }
  | { type: 'lasso'; points: Vec[]; base: string[] }
  | { type: 'erase'; hit: Set<string>; lastWorld: Vec }
  | { type: 'laser' };

interface MoveInput {
  screen: Vec;
  world: Vec;
  shift: boolean;
  alt: boolean;
  mod: boolean;
}

/** A red dot, like the pointer it draws. */
const LASER_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Ccircle cx='10' cy='10' r='4.5' fill='red' stroke='white' stroke-width='1.5'/%3E%3C/svg%3E") 10 10, crosshair`;

/** A shorter drag with the text tool counts as a click. */
const TEXT_DRAG_PX = 24;

/** New random colours. A transparent fill stays transparent. */
const randomStyle = (style: DrawStyle): DrawStyle => {
  const pair = pickRandomStyleColors(style.fill);
  return {
    ...style,
    stroke: pair.stroke,
    fill: style.fill === 'transparent' ? 'transparent' : pair.fill,
  };
};

const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

export interface CanvasWorkspaceProps {
  client: CanvasCollabClient;
  docId: string;
  role: Role;
  user: { id: string; name: string };
}

export function CanvasWorkspace({ client, docId, role, user }: CanvasWorkspaceProps) {
  const { notify } = useToast();
  const { resolved } = useTheme();
  const dark = resolved === 'dark';

  /* ------------------------------------------------------------------------------------------ */
  /* Session state                                                                                */
  /* ------------------------------------------------------------------------------------------ */
  const [effectiveRole, setEffectiveRole] = useState<Role>(role);
  const [revokedReason, setRevokedReason] = useState<string | null>(null);
  const canEdit = canEditRole(effectiveRole) && revokedReason === null;
  useEffect(() => setEffectiveRole(role), [role]);

  const copiedStyleRef = useRef<CanvasShapePatch | null>(null);
  /** The click-by-click line or arrow being placed. */
  const pathRef = useRef<{ tool: 'line' | 'arrow'; pts: Vec[] } | null>(null);
  const pathDoneRef = useRef(0);
  const finishPathRef = useRef<() => void>(() => {});
  /** Bindings being made right now, so their targets can be highlighted. */
  const [bindHint, setBindHint] = useState<string[]>([]);
  const [shapes, setShapes] = useState<CanvasShape[]>(() => client.getShapes());
  const [status, setStatus] = useState<CollabStatus>('offline');
  const [onlineUsers, setOnlineUsers] = useState<CanvasPresenceUser[]>([]);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    setShapes(client.getShapes());
    const unsubShapes = client.on('shapes', setShapes);
    const unsubStatus = client.on('status', setStatus);
    const unsubAw = client.on('awareness', setOnlineUsers);
    const unsubCtrl = client.on('control', (event) => {
      if (event.type === 'role_changed' && event.userId === user.id) {
        setEffectiveRole(event.role);
        notify(`Your role was updated to ${event.role}`, 'info');
      } else if (event.type === 'doc_deleted') {
        setRevokedReason('This canvas was deleted.');
      } else if (event.type === 'access_revoked' && event.userId === user.id) {
        setRevokedReason('Your access to this canvas was revoked.');
      }
    });
    const unsubClosed = client.on('closed', ({ code, reason }) => {
      if (code === WS_CLOSE_CODE.FORBIDDEN) {
        setRevokedReason(reason || 'Access to this canvas was revoked.');
      }
    });
    client.connect();
    return () => {
      unsubShapes();
      unsubStatus();
      unsubAw();
      unsubCtrl();
      unsubClosed();
      client.disconnect();
    };
  }, [client, notify, user.id]);

  /* ------------------------------------------------------------------------------------------ */
  /* UI state                                                                                     */
  /* ------------------------------------------------------------------------------------------ */
  const [tool, setToolState] = useState<Tool>('select');
  const [toolLocked, setToolLocked] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [vp, setVpState] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [style, setStyle] = useState<DrawStyle>(DEFAULT_STYLE);
  const [settings, setSettingsState] = useState<CanvasSettings>(DEFAULT_SETTINGS);
  const [leftTab, setLeftTab] = useState<LeftTab | null>(null);
  const [panelMode, setPanelMode] = useState<'auto' | 'open' | 'closed'>('auto');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [draft, setDraft] = useState<CanvasShape | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [layerHoverId, setLayerHoverId] = useState<string | null>(null);
  const [erasing, setErasing] = useState<Set<string>>(new Set());
  const [eraserTrailPath, setEraserTrailPath] = useState<string | null>(null);
  const [eraserCursor, setEraserCursor] = useState<Vec | null>(null);
  const [panning, setPanning] = useState(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const [hoverCursor, setHoverCursor] = useState('default');
  const [dropActive, setDropActive] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [histVersion, setHistVersion] = useState(0);
  const [lasso, setLasso] = useState<Vec[] | null>(null);
  const [bucketColor, setBucketColor] = useState('#fef08a');
  const [embedOpen, setEmbedOpen] = useState(false);
  const [activeEmbed, setActiveEmbed] = useState<string | null>(null);
  const remoteLaserRef = useRef(new Map<string, EraserPoint[]>());

  /* ------------------------------------------------------------------------------------------ */
  /* Refs mirroring state for event handlers that outlive a render                                */
  /* ------------------------------------------------------------------------------------------ */
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const vpRef = useRef(vp);
  const sizeRef = useRef(size);
  const toolRef = useRef(tool);
  const toolLockedRef = useRef(toolLocked);
  const selRef = useRef(selectedIds);
  const shapesRef = useRef(shapes);
  const settingsRef = useRef(settings);
  const styleRef = useRef(style);
  const canEditRef = useRef(canEdit);
  const editingRef = useRef(editingId);
  const editValueRef = useRef(editValue);
  const spaceRef = useRef(false);
  const interactionRef = useRef<Interaction | null>(null);
  const pointersRef = useRef(new Map<number, Vec>());
  const pinchRef = useRef<{ dist: number; mid: Vec } | null>(null);
  const pendingMoveRef = useRef<MoveInput | null>(null);
  const frameRef = useRef<number | null>(null);
  const animRef = useRef<number | null>(null);
  const autoFitRef = useRef(true);
  const initializedRef = useRef(false);
  const historyRef = useRef(new HistoryStack());
  const clipboardRef = useRef('');
  const pasteCountRef = useRef(0);
  const insertCountRef = useRef(0);
  const pendingCreateRef = useRef<{
    id: string;
    before: Map<string, CanvasShape>;
    /** Filled shape a new text was placed on, whose contrast colour it borrowed. */
    host?: Rect;
  } | null>(null);
  const lastWorldRef = useRef<Vec | null>(null);
  const eraserTrailRef = useRef<EraserPoint[]>([]);
  const eraserTimerRef = useRef<number | null>(null);
  const laserRef = useRef<SVGGElement | null>(null);
  const laserColorRef = useRef(new Map<string, string>());
  const laserStrokesRef = useRef<EraserPoint[][]>([]);
  const laserFrameRef = useRef<number | null>(null);

  vpRef.current = vp;
  sizeRef.current = size;
  toolRef.current = tool;
  toolLockedRef.current = toolLocked;
  selRef.current = selectedIds;
  shapesRef.current = shapes;
  settingsRef.current = settings;
  styleRef.current = style;
  canEditRef.current = canEdit;
  editingRef.current = editingId;
  editValueRef.current = editValue;

  const byId = useMemo(() => new Map(shapes.map((s) => [s.id, s])), [shapes]);
  const selected = useMemo(
    () => selectedIds.map((id) => byId.get(id)).filter((s): s is CanvasShape => Boolean(s)),
    [selectedIds, byId],
  );
  const others = useMemo(
    () => onlineUsers.filter((u) => u.clientId !== client.awareness.clientID),
    [onlineUsers, client],
  );

  /* ------------------------------------------------------------------------------------------ */
  /* Small utilities                                                                              */
  /* ------------------------------------------------------------------------------------------ */
  const setVp = useCallback((next: Viewport) => {
    vpRef.current = next;
    setVpState(next);
  }, []);

  const cancelAnim = useCallback(() => {
    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
  }, []);

  const animateTo = useCallback(
    (target: Viewport, ms = 260) => {
      cancelAnim();
      const from = vpRef.current;
      if (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        setVp(target);
        return;
      }
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / ms);
        const e = 1 - (1 - t) ** 3;
        setVp({
          zoom: from.zoom * (target.zoom / from.zoom) ** e,
          x: from.x + (target.x - from.x) * e,
          y: from.y + (target.y - from.y) * e,
        });
        animRef.current = t < 1 ? requestAnimationFrame(tick) : null;
      };
      animRef.current = requestAnimationFrame(tick);
    },
    [cancelAnim, setVp],
  );

  const select = useCallback(
    (picked: string[]) => {
      // Picking one member of a group picks all of it.
      const ids = withGroups(picked, client.getShapes());
      selRef.current = ids;
      setSelectedIds(ids);
      client.setSelection(ids);
    },
    [client],
  );

  const setTool = useCallback(
    (next: Tool) => {
      if (editingRef.current) commitEdit();
      finishPathRef.current();
      toolRef.current = next;
      setToolState(next);
      setDraft(null);
      if (next !== 'select' && next !== 'hand' && selRef.current.length > 0) select([]);
    },
    [select],
  );

  /** Returns to the select tool without committing or deselecting (used right after creating). */
  const resetToSelect = useCallback(() => {
    toolRef.current = 'select';
    setToolState('select');
    setDraft(null);
  }, []);

  const localPoint = (e: { clientX: number; clientY: number }): Vec => {
    const r = containerRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  const viewportCenterWorld = (): Vec =>
    screenToWorld(vpRef.current, { x: sizeRef.current.width / 2, y: sizeRef.current.height / 2 });

  /** Runs `fn` and records what it changed as one undoable step. */
  const mutate = useCallback(
    (label: string, fn: () => void, opts?: { coalesce?: string }) => {
      const before = snapshotShapes(client.getShapes());
      fn();
      const after = snapshotShapes(client.getShapes());
      historyRef.current.record({
        label,
        changes: diffSnapshots(before, after),
        coalesceKey: opts?.coalesce,
      });
      setHistVersion((v) => v + 1);
    },
    [client],
  );

  const recordTx = useCallback(
    (label: string, tx: Map<string, CanvasShape>, ids: string[]) => {
      const changes = diffSnapshots(tx, snapshotShapes(client.getShapes()), ids);
      historyRef.current.record({ label, changes });
      setHistVersion((v) => v + 1);
    },
    [client],
  );

  const pushEraserPoint = useCallback((screen: Vec) => {
    const now = Date.now();
    const trail = eraserTrailRef.current.filter((p) => now - p.t < ERASER_TRAIL_MS);
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(screen.x - last.x, screen.y - last.y) >= 1.5) {
      trail.push({ x: screen.x, y: screen.y, t: now });
    }
    eraserTrailRef.current = trail;
    setEraserTrailPath(buildEraserTrailPath(trail, now));

    if (eraserTimerRef.current === null && typeof window !== 'undefined') {
      eraserTimerRef.current = window.setInterval(() => {
        const t = Date.now();
        const active = eraserTrailRef.current.filter((p) => t - p.t < ERASER_TRAIL_MS);
        eraserTrailRef.current = active;
        if (active.length === 0) {
          if (eraserTimerRef.current !== null) {
            clearInterval(eraserTimerRef.current);
            eraserTimerRef.current = null;
          }
          setEraserTrailPath(null);
        } else {
          setEraserTrailPath(buildEraserTrailPath(active, t));
        }
      }, 16);
    }
  }, []);

  const drawLaser = useCallback(() => {
    const now = Date.now();
    const alive = (points: EraserPoint[]) => points.filter((p) => now - p.t < LASER_TRAIL_MS);
    const drawing = interactionRef.current?.type === 'laser';
    const all = laserStrokesRef.current;
    laserStrokesRef.current = all
      .map(alive)
      // Keep the live stroke even while the pointer rests, or the next point has nowhere to go.
      .filter((st, i) => st.length > 0 || (drawing && i === all.length - 1));
    for (const [key, points] of remoteLaserRef.current) {
      const kept = alive(points);
      if (kept.length) remoteLaserRef.current.set(key, kept);
      else remoteLaserRef.current.delete(key);
    }
    const trails = [
      ...laserStrokesRef.current.map((points) => ({ points, color: '#ff0000' })),
      ...[...remoteLaserRef.current].map(([key, points]) => ({
        points,
        color: laserColorRef.current.get(key) ?? '#ff0000',
      })),
    ];
    const group = laserRef.current;
    if (group) {
      while (group.childElementCount > trails.length) group.lastElementChild!.remove();
      trails.forEach((trail, i) => {
        const path =
          group.children[i] ??
          group.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
        const screen = trail.points.map((p) => ({ ...worldToScreen(vpRef.current, p), t: p.t }));
        path.setAttribute('d', buildLaserPath(screen, now));
        path.setAttribute('fill', trail.color);
      });
    }
    const busy = remoteLaserRef.current.size > 0 || laserStrokesRef.current.some((st) => st.length);
    laserFrameRef.current = busy ? requestAnimationFrame(drawLaser) : null;
  }, []);

  const pushLaserPoint = useCallback(
    (world: Vec) => {
      const stroke = laserStrokesRef.current.at(-1);
      const last = stroke?.at(-1);
      // Light smoothing takes the jitter out of the hand without trailing behind it.
      const p = last
        ? { x: last.x + (world.x - last.x) * 0.7, y: last.y + (world.y - last.y) * 0.7 }
        : world;
      stroke?.push({ ...p, t: Date.now() });
      if (laserFrameRef.current === null) laserFrameRef.current = requestAnimationFrame(drawLaser);
    },
    [drawLaser],
  );

  // Show collaborators' laser pointers too.
  useEffect(() => {
    for (const u of others) {
      if (!u.laser || !u.cursor) continue;
      const key = `${u.clientId}:${u.laser}`;
      const points = remoteLaserRef.current.get(key) ?? [];
      const last = points.at(-1);
      if (last && last.x === u.cursor.x && last.y === u.cursor.y) continue;
      laserColorRef.current.set(key, u.color);
      points.push({ ...u.cursor, t: Date.now() });
      remoteLaserRef.current.set(key, points);
      if (laserFrameRef.current === null) laserFrameRef.current = requestAnimationFrame(drawLaser);
    }
  }, [others, drawLaser]);

  const connect = (start: Vec, end: Vec) => {
    const reach = 14 / vpRef.current.zoom;
    const startBinding = bindingAt(shapesRef.current, start, reach);
    const endBinding = bindingAt(shapesRef.current, end, reach);
    const same = bindingTarget(startBinding) === bindingTarget(endBinding);
    return { startBinding, endBinding: same ? '' : endBinding };
  };

  const previewPath = (cursor: Vec, free: boolean) => {
    const path = pathRef.current;
    if (!path) return;
    const pts = [...path.pts, cursor];
    const st = styleRef.current;
    const binds = free ? { startBinding: '', endBinding: '' } : connect(pts[0]!, cursor);
    setBindHint([binds.startBinding, binds.endBinding].filter(Boolean));
    const preview = blankShape({
      ...binds,
      kind: path.tool,
      ...boxFromWorldPoints(pts),
      src: 'corners',
      stroke: st.stroke,
      strokeWidth: st.strokeWidth,
      strokeStyle: st.strokeStyle,
      opacity: st.opacity,
    });
    setDraft(resolveConnectors([...shapesRef.current, preview]).at(-1)!);
  };

  const createLine = (tool: 'line' | 'arrow', pts: Vec[], free: boolean) => {
    const spec = specFor(tool, { x: 0, y: 0, width: 1, height: 1 }, styleRef.current, {
      ...boxFromWorldPoints(pts),
      // Marks hand-placed corners, so a right-angled path is never re-routed as an elbow.
      src: pts.length > 2 ? 'corners' : '',
      ...(free ? {} : connect(pts[0]!, pts[pts.length - 1]!)),
    });
    const before = snapshotShapes(client.getShapes());
    const [created] = client.createShapes([spec]);
    if (!created) return;
    if (settingsRef.current.randomColors) {
      const next = randomStyle(styleRef.current);
      styleRef.current = next;
      setStyle(next);
    }
    recordTx(`Add ${tool}`, before, [created.id]);
    select([created.id]);
    if (!toolLockedRef.current) resetToSelect();
  };

  const finishPath = (free = false) => {
    const path = pathRef.current;
    if (!path) return;
    pathRef.current = null;
    pathDoneRef.current = Date.now();
    setDraft(null);
    setBindHint([]);
    if (path.pts.length > 1) createLine(path.tool, path.pts, free);
  };
  finishPathRef.current = () => finishPath();

  const hitTest = (world: Vec, skip?: Set<string>): CanvasShape | null => {
    const list = shapesRef.current;
    const tol = 5 / vpRef.current.zoom;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const s = list[i]!;
      if (skip?.has(s.id) || (skip && s.locked)) continue;
      // A filled loop can be grabbed anywhere inside, not only on its line.
      if (pointInShape(s, world, tol) || (s.fill !== 'transparent' && insideClosedPath(s, world)))
        return s;
    }
    return null;
  };

  /* ------------------------------------------------------------------------------------------ */
  /* Viewport actions                                                                             */
  /* ------------------------------------------------------------------------------------------ */
  const fitBounds = useCallback(
    (bounds: Rect | null, animate = true, maxZoom = 1.5) => {
      const s = sizeRef.current;
      if (s.width === 0) return;
      const target = bounds
        ? fitViewport(bounds, s, Math.min(96, Math.max(24, s.width * 0.08)), maxZoom)
        : { x: s.width / 2, y: s.height / 2, zoom: 1 };
      if (animate) animateTo(target);
      else setVp(target);
    },
    [animateTo, setVp],
  );

  const zoomBy = (factor: number) => {
    const s = sizeRef.current;
    autoFitRef.current = false;
    const v = vpRef.current;
    animateTo(zoomAt(v, { x: s.width / 2, y: s.height / 2 }, v.zoom * factor), 200);
  };
  const zoomTo100 = () => {
    const s = sizeRef.current;
    autoFitRef.current = false;
    animateTo(zoomAt(vpRef.current, { x: s.width / 2, y: s.height / 2 }, 1), 200);
  };
  const fitAll = () => {
    autoFitRef.current = false;
    fitBounds(boundsOf(shapesRef.current));
  };
  const fitSelection = () => {
    autoFitRef.current = false;
    const sel = selRef.current
      .map((id) => shapesRef.current.find((s) => s.id === id))
      .filter((s): s is CanvasShape => Boolean(s));
    if (sel.length > 0) fitBounds(boundsOf(sel), true, 2);
  };

  /** Brings freshly inserted content into view without zooming in. */
  const reveal = (bounds: Rect) => {
    const s = sizeRef.current;
    const cur = vpRef.current;
    const tl = worldToScreen(cur, { x: bounds.x, y: bounds.y });
    const br = worldToScreen(cur, { x: bounds.x + bounds.width, y: bounds.y + bounds.height });
    const inside = tl.x >= 0 && tl.y >= 0 && br.x <= s.width && br.y <= s.height;
    if (!inside && s.width > 0)
      animateTo(fitViewport(bounds, s, 120, Math.max(cur.zoom, MIN_ZOOM)));
  };

  /* ------------------------------------------------------------------------------------------ */
  /* Text editing                                                                                 */
  /* ------------------------------------------------------------------------------------------ */
  const beginEdit = (id: string) => {
    const shape = client.getShapes().find((s) => s.id === id);
    if (!shape || !canEditRef.current || shape.locked) return;
    select([id]);
    editingRef.current = id;
    editValueRef.current = shape.text;
    setEditingId(id);
    setEditValue(shape.text);
  };

  function commitEdit() {
    const id = editingRef.current;
    if (!id) return;
    const value = editValueRef.current;
    editingRef.current = null;
    setEditingId(null);
    const shape = client.getShapes().find((s) => s.id === id);
    const pending = pendingCreateRef.current?.id === id ? pendingCreateRef.current : null;
    pendingCreateRef.current = null;
    if (!shape) return;
    if (pending && shape.kind === 'text' && value.trim() === '') {
      client.deleteShape(id);
      select([]);
      return;
    }
    if (shape.kind === 'text' && value.trim() === '') {
      mutate('Delete', () => client.deleteShape(id));
      select([]);
      return;
    }
    // Text that spills off its filled host goes back to the theme colour, or it could vanish.
    const host = pending?.host;
    if (host) {
      const box = textBox(shape, value);
      const fits =
        box.x + TEXT_PADDING >= host.x &&
        box.x + box.width - TEXT_PADDING <= host.x + host.width &&
        box.y + TEXT_PADDING >= host.y &&
        box.y + box.height - TEXT_PADDING <= host.y + host.height;
      if (!fits) client.updateShape(id, { color: 'auto' });
    }
    if (value !== shape.text) {
      const patch: CanvasShapePatch = { text: value };
      if (shape.kind === 'text') Object.assign(patch, textBox(shape, value));
      if (pending) {
        client.updateShape(id, patch);
        recordTx(`Add ${shape.kind}`, pending.before, [id]);
      } else {
        mutate('Edit text', () => client.updateShape(id, patch));
      }
    } else if (pending) {
      recordTx(`Add ${shape.kind}`, pending.before, [id]);
    }
  }

  /* ------------------------------------------------------------------------------------------ */
  /* Content actions                                                                              */
  /* ------------------------------------------------------------------------------------------ */
  const editableSelection = () =>
    selRef.current
      .map((id) => client.getShapes().find((s) => s.id === id))
      .filter((s): s is CanvasShape => Boolean(s) && !s!.locked);

  /** The selection plus the contents of any selected frame. */
  const selectionWithChildren = () => {
    const all = client.getShapes();
    const ids = new Set(withFrameChildren(selRef.current, all));
    return all.filter((s) => ids.has(s.id));
  };

  const deleteSelection = (withChildren = false) => {
    if (!canEditRef.current) return;
    const ids = (withChildren ? selectionWithChildren() : editableSelection())
      .filter((s) => !s.locked)
      .map((s) => s.id);
    if (ids.length === 0) return;
    mutate('Delete', () => client.deleteShapes(ids));
    select([]);
  };

  const setGroup = (grouped: boolean) => {
    if (!canEditRef.current) return;
    const list = editableSelection();
    if (list.length === 0 || (grouped && list.length < 2)) return;
    const groupId = grouped ? list.map((s) => s.id).sort()[0]! : '';
    mutate(grouped ? 'Group' : 'Ungroup', () =>
      client.updateShapes(list.map((s) => ({ id: s.id, patch: { groupId } }))),
    );
  };

  const flip = (axis: FlipAxis) => {
    if (!canEditRef.current) return;
    const list = editableSelection().filter((s) => !s.locked);
    if (list.length === 0) return;
    mutate('Flip', () => client.updateShapes(flipPatches(list, axis)));
  };

  const copyStyle = () => {
    const first = selectionWithChildren()[0];
    if (first) copiedStyleRef.current = styleOf(first);
  };

  const duplicateSelection = () => {
    if (!canEditRef.current) return;
    const src = selectionWithChildren();
    if (src.length === 0) return;
    let created: CanvasShape[] = [];
    mutate('Duplicate', () => {
      created = client.createShapes(
        src.map((s) => ({ ...specFromShape(s), x: s.x + 24, y: s.y + 24, locked: false })),
      );
    });
    select(created.map((s) => s.id));
  };

  const copySelection = (dt?: DataTransfer | null) => {
    const src = selectionWithChildren();
    if (src.length === 0) return false;
    const text = serializeShapes(src);
    clipboardRef.current = text;
    pasteCountRef.current = 0;
    if (dt) dt.setData('text/plain', text);
    else void navigator.clipboard?.writeText(text).catch(() => undefined);
    return true;
  };

  const pasteSpecs = (specs: ShapeSpec[]) => {
    if (!canEditRef.current || specs.length === 0) return;
    const rects = specs.map((s) => ({
      x: s.x ?? 0,
      y: s.y ?? 0,
      width: s.width ?? 1,
      height: s.height ?? 1,
    }));
    const bounds = unionRects(rects)!;
    pasteCountRef.current += 1;
    const view = screenToWorld(vpRef.current, { x: 0, y: 0 });
    const viewEnd = screenToWorld(vpRef.current, {
      x: sizeRef.current.width,
      y: sizeRef.current.height,
    });
    const center = boxCenter(bounds);
    const visible =
      center.x > view.x && center.x < viewEnd.x && center.y > view.y && center.y < viewEnd.y;
    const target = visible
      ? { x: center.x + 24 * pasteCountRef.current, y: center.y + 24 * pasteCountRef.current }
      : viewportCenterWorld();
    const dx = target.x - center.x;
    const dy = target.y - center.y;
    let created: CanvasShape[] = [];
    mutate('Paste', () => {
      created = client.createShapes(
        specs.map((s) => ({
          ...s,
          x: Math.round((s.x ?? 0) + dx),
          y: Math.round((s.y ?? 0) + dy),
          locked: false,
        })),
      );
    });
    select(created.map((s) => s.id));
    resetToSelect();
  };

  const pasteFromMenu = async () => {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      text = clipboardRef.current;
    }
    const specs = parseClipboard(text) ?? parseClipboard(clipboardRef.current);
    if (specs) pasteSpecs(specs);
    else notify('Nothing to paste', 'info');
  };

  const toggleLock = (ids?: string[]) => {
    if (!canEditRef.current) return;
    const targets = (ids ?? selRef.current)
      .map((id) => client.getShapes().find((s) => s.id === id))
      .filter((s): s is CanvasShape => Boolean(s));
    if (targets.length === 0) return;
    const lock = !targets.every((s) => s.locked);
    mutate(lock ? 'Lock' : 'Unlock', () =>
      client.updateShapes(targets.map((s) => ({ id: s.id, patch: { locked: lock } }))),
    );
  };

  const reorder = (mode: ReorderMode) => {
    const ids = editableSelection().map((s) => s.id);
    if (!canEditRef.current || ids.length === 0) return;
    mutate('Arrange', () => client.reorder(ids, mode));
  };

  const align = (mode: AlignMode) => {
    const list = editableSelection();
    if (list.length < 2) return;
    const rects = list.map((s) => boxBounds(s));
    const pos = alignRects(rects, mode);
    mutate('Align', () =>
      client.updateShapes(
        list.map((s, i) => ({
          id: s.id,
          patch: {
            x: Math.round(s.x + (pos[i]!.x - rects[i]!.x)),
            y: Math.round(s.y + (pos[i]!.y - rects[i]!.y)),
          },
        })),
      ),
    );
  };

  const distribute = (axis: 'x' | 'y') => {
    const list = editableSelection();
    if (list.length < 3) return;
    const rects = list.map((s) => boxBounds(s));
    const pos = distributeRects(rects, axis);
    mutate('Distribute', () =>
      client.updateShapes(
        list.map((s, i) => ({
          id: s.id,
          patch: {
            x: Math.round(s.x + (pos[i]!.x - rects[i]!.x)),
            y: Math.round(s.y + (pos[i]!.y - rects[i]!.y)),
          },
        })),
      ),
    );
  };

  const nudge = (dx: number, dy: number) => {
    const list = selectionWithChildren().filter((s) => !s.locked);
    if (!canEditRef.current || list.length === 0) return;
    mutate(
      'Move',
      () =>
        client.updateShapes(list.map((s) => ({ id: s.id, patch: { x: s.x + dx, y: s.y + dy } }))),
      {
        coalesce: `nudge:${list.map((s) => s.id).join(',')}`,
      },
    );
  };

  const selectAll = () => select(shapesRef.current.filter((s) => !s.locked).map((s) => s.id));

  /** Properties panel / contextual toolbar changes. Applies to the selection and remembers the style. */
  const applyPatch = (patch: CanvasShapePatch, coalesce?: string) => {
    const keys: Array<keyof DrawStyle> = [
      'fill',
      'stroke',
      'strokeWidth',
      'strokeStyle',
      'opacity',
      'fontFamily',
      'fontSize',
      'textAlign',
      'color',
      'radius',
    ];
    const remembered: Partial<DrawStyle> = {};
    for (const k of keys)
      if (k in patch)
        (remembered as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k];
    if (Object.keys(remembered).length > 0) setStyle((prev) => ({ ...prev, ...remembered }));
    if (!canEditRef.current) return;
    const list = editableSelection();
    if (list.length === 0) return;
    const items = list.map((s) => {
      const next: CanvasShapePatch = { ...patch };
      if (s.kind === 'line' || s.kind === 'arrow') delete next.rotation;
      if (s.kind === 'text' && ('fontSize' in patch || 'fontFamily' in patch))
        Object.assign(next, textBox({ ...s, ...patch }, s.text));
      return { id: s.id, patch: next };
    });
    mutate('Edit properties', () => client.updateShapes(items), {
      coalesce:
        coalesce ?? `props:${Object.keys(patch).join(',')}:${list.map((s) => s.id).join(',')}`,
    });
  };

  const randomizeSelectionColors = () => {
    if (!canEditRef.current) return;
    const list = editableSelection();
    if (list.length === 0) return;
    mutate('Randomize colors', () => {
      client.updateShapes(
        list.map((shape) => {
          const pair = pickRandomStyleColors(shape.fill);
          const patch: CanvasShapePatch = { stroke: pair.stroke };
          if (shape.kind !== 'line' && shape.kind !== 'arrow' && shape.kind !== 'draw') {
            patch.fill = pair.fill;
          }
          return { id: shape.id, patch };
        }),
      );
    });
  };

  const handleExport = async (format: 'svg' | 'png' | 'json' | 'copy-png') => {
    if (format === 'json') {
      exportCanvasAsJson(shapesRef.current, {
        boardMode: settingsRef.current.boardMode,
        monochrome: settingsRef.current.monochrome,
        filename: 'collabdocs-canvas.json',
      });
      notify('Exported JSON', 'success');
      return;
    }
    const svg = svgRef.current;
    if (!svg) return;
    const background = boardBackground(settingsRef.current.boardMode, dark);
    // With a single frame selected, export just that frame.
    const sel = selRef.current;
    const frameSelected =
      sel.length === 1 && shapesRef.current.some((s) => s.id === sel[0] && s.kind === 'frame');
    const only = frameSelected ? new Set(withFrameChildren(sel, shapesRef.current)) : undefined;
    try {
      if (format === 'svg') {
        await exportCanvasToSvg(svg, shapesRef.current, {
          background,
          only,
          monochrome: settingsRef.current.monochrome,
          filename: 'collabdocs-canvas.svg',
        });
        notify('Exported SVG', 'success');
      } else if (format === 'copy-png') {
        await copyCanvasAsPng(svg, shapesRef.current, {
          background,
          only,
          monochrome: settingsRef.current.monochrome,
        });
        notify('Copied PNG to clipboard', 'success');
      } else {
        await exportCanvasToPng(svg, shapesRef.current, {
          background,
          only,
          monochrome: settingsRef.current.monochrome,
          filename: 'collabdocs-canvas.png',
        });
        notify('Exported PNG', 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export failed', 'error');
    }
  };

  const renameLayer = (id: string, name: string) =>
    mutate('Rename layer', () => client.updateShape(id, { name }));

  const selectLayer = (id: string, additive: boolean) => {
    if (additive) {
      select(
        selRef.current.includes(id)
          ? selRef.current.filter((x) => x !== id)
          : [...selRef.current, id],
      );
    } else {
      select([id]);
    }
    if (toolRef.current !== 'select') setTool('select');
  };

  /* ------------------------------------------------------------------------------------------ */
  /* Insertion (library, templates, uploads)                                                      */
  /* ------------------------------------------------------------------------------------------ */
  const insertSpecs = (label: string, specs: LibrarySpec[], at?: Vec) => {
    if (!canEditRef.current || specs.length === 0) return;
    insertCountRef.current += 1;
    // A drop event without usable coordinates must never write NaN into the document.
    const target = at && Number.isFinite(at.x) && Number.isFinite(at.y) ? at : undefined;
    const cascade = target ? 0 : ((insertCountRef.current - 1) % 6) * 24;
    const center = target ?? viewportCenterWorld();
    const placed = placeSpecs(specs, { x: center.x + cascade, y: center.y + cascade });
    let created: CanvasShape[] = [];
    mutate(label, () => {
      created = client.createShapes(placed);
    });
    select(created.map((s) => s.id));
    resetToSelect();
    const b = boundsOf(created);
    if (b) reveal(b);
  };

  const insertAsset = (id: string, at?: Vec) => {
    const asset = ASSET_BY_ID.get(id);
    if (asset) insertSpecs(`Add ${asset.label.toLowerCase()}`, asset.make(), at);
  };

  const insertTemplate = (id: string, at?: Vec) => {
    const tpl = TEMPLATES.find((t) => t.id === id);
    if (tpl) insertSpecs(`Insert ${tpl.label.toLowerCase()}`, tpl.make(), at);
  };

  const uploadImage = async (file: File, at?: Vec) => {
    if (!canEditRef.current) return;
    if (!(IMAGE_MIMES as readonly string[]).includes(file.type)) {
      notify('Only PNG, JPEG, WebP or GIF images are supported', 'error');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      notify('Images must be 5 MB or smaller', 'error');
      return;
    }
    setUploading((n) => n + 1);
    try {
      const blobUrl = URL.createObjectURL(file);
      const dims = await readImageSize(blobUrl);
      const { objectKey, uploadUrl } = await api.presignUpload({
        docId,
        mime: file.type as ImageMime,
        sizeBytes: file.size,
      });
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!res.ok) throw new Error('The image could not be uploaded');
      const src = `obj:${objectKey}`;
      rememberLocalPreview(src, blobUrl);
      const scale = Math.min(1, 480 / Math.max(dims.w, dims.h));
      const w = Math.max(24, Math.round(dims.w * scale));
      const h = Math.max(24, Math.round(dims.h * scale));
      const center = at ?? viewportCenterWorld();
      let created: CanvasShape[] = [];
      mutate('Add image', () => {
        created = client.createShapes([
          {
            kind: 'image',
            x: Math.round(center.x - w / 2),
            y: Math.round(center.y - h / 2),
            width: w,
            height: h,
            src,
            fill: 'transparent',
            strokeWidth: 0,
            radius: 8,
            text: file.name.slice(0, 80),
          },
        ]);
      });
      select(created.map((s) => s.id));
      resetToSelect();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Image upload failed', 'error');
    } finally {
      setUploading((n) => Math.max(0, n - 1));
    }
  };

  const insertEmbed = (url: string) =>
    insertSpecs('Add web embed', [
      { kind: 'embed', x: 0, y: 0, width: 480, height: 270, src: url, fill: 'transparent' },
    ] as LibrarySpec[]);

  const openFilePicker = () => {
    if (!canEditRef.current) return;
    fileInputRef.current?.click();
  };

  /* ------------------------------------------------------------------------------------------ */
  /* Undo / redo                                                                                  */
  /* ------------------------------------------------------------------------------------------ */
  const runHistory = (direction: 'undo' | 'redo') => {
    if (!canEditRef.current) return;
    if (editingRef.current) commitEdit();
    const entry =
      direction === 'undo' ? historyRef.current.popUndo() : historyRef.current.popRedo();
    if (!entry) return;
    const updates: Array<{ id: string; patch: CanvasShapePatch }> = [];
    const removes: string[] = [];
    const restores: string[] = [];
    const touched = applyChanges(entry.changes, direction, {
      update: (id, patch) => updates.push({ id, patch }),
      remove: (id) => removes.push(id),
      restore: (id) => restores.push(id),
    });
    if (restores.length > 0) client.restoreShapes(restores);
    if (updates.length > 0) client.updateShapes(updates);
    if (removes.length > 0) client.deleteShapes(removes);
    const alive = new Set(client.getShapes().map((s) => s.id));
    select(touched.filter((id) => alive.has(id)));
    setHistVersion((v) => v + 1);
  };

  /* ------------------------------------------------------------------------------------------ */
  /* Pointer interactions                                                                         */
  /* ------------------------------------------------------------------------------------------ */
  const currentFrameHandles = (): HandleSpec[] => {
    const sel = selRef.current
      .map((id) => shapesRef.current.find((s) => s.id === id))
      .filter((s): s is CanvasShape => Boolean(s));
    return selectionFrame(sel, vpRef.current, canEditRef.current)?.handles ?? [];
  };

  const startMove = (
    ids: string[],
    world: Vec,
    screen: Vec,
    duplicate: boolean,
    narrowTo: string | null,
  ) => {
    const tx = snapshotShapes(client.getShapes());
    let moveIds = withFrameChildren(ids, client.getShapes()).filter((id) => !tx.get(id)?.locked);
    if (moveIds.length === 0) return;
    if (duplicate) {
      const src = moveIds.map((id) => tx.get(id)!).filter(Boolean);
      const created = client.createShapes(src.map((s) => ({ ...specFromShape(s) })));
      moveIds = created.map((s) => s.id);
      select(moveIds);
    }
    const now = client.getShapes();
    const moving = now.filter((s) => moveIds.includes(s.id));
    const bounds = unionRects(moving.map((s) => boxBounds(s)));
    if (!bounds) return;
    const idSet = new Set(moveIds);
    interactionRef.current = {
      type: 'move',
      ids: moveIds,
      startWorld: world,
      startScreen: screen,
      orig: new Map(moving.map((s) => [s.id, { x: s.x, y: s.y }])),
      bounds,
      moved: false,
      tx,
      others: now
        .filter((s) => !idSet.has(s.id))
        .slice(-400)
        .map((s) => boxBounds(s)),
      narrowTo: duplicate ? null : narrowTo,
    };
  };

  const startHandle = (hit: HandleSpec, world: Vec) => {
    const tx = snapshotShapes(client.getShapes());
    const sel = selRef.current.map((id) => tx.get(id)).filter((s): s is CanvasShape => Boolean(s));
    if (sel.length === 0) return;
    if (hit.target.kind === 'rotate') {
      const s = sel[0]!;
      const center = boxCenter(s);
      interactionRef.current = {
        type: 'rotate',
        id: s.id,
        center,
        startAngle: Math.atan2(world.y - center.y, world.x - center.x),
        orig: s,
        tx,
      };
    } else if (hit.target.kind === 'vertex' || hit.target.kind === 'midpoint') {
      interactionRef.current = {
        type: 'vertex',
        id: sel[0]!.id,
        index: hit.target.index,
        insertAt: hit.target.kind === 'midpoint' ? hit.pos : undefined,
        orig: sel[0]!,
        tx,
      };
    } else if (sel.length === 1) {
      interactionRef.current = {
        type: 'resize',
        id: sel[0]!.id,
        handle: hit.target.handle,
        orig: sel[0]!,
        tx,
      };
    } else {
      interactionRef.current = {
        type: 'resizeGroup',
        ids: sel.map((s) => s.id),
        handle: hit.target.handle,
        bounds: unionRects(sel.map((s) => boxBounds(s)))!,
        orig: new Map(sel.map((s) => [s.id, s])),
        tx,
      };
    }
  };

  const beginSelectGesture = (world: Vec, screen: Vec, e: ReactPointerEvent) => {
    if (selRef.current.length > 0 && canEditRef.current) {
      const hit = hitHandle(currentFrameHandles(), screen);
      if (hit) {
        startHandle(hit, world);
        return;
      }
    }
    const hit = hitTest(world);
    if (hit) {
      const sel = selRef.current;
      if (e.shiftKey) {
        const whole = withGroups([hit.id], shapesRef.current);
        select(sel.includes(hit.id) ? sel.filter((id) => !whole.includes(id)) : [...sel, hit.id]);
        return;
      }
      const inSelection = sel.includes(hit.id);
      if (!inSelection) select([hit.id]);
      if (canEditRef.current) {
        startMove(
          inSelection ? sel : selRef.current,
          world,
          screen,
          e.altKey,
          inSelection && sel.length > 1 ? hit.id : null,
        );
      }
      return;
    }
    if (!e.shiftKey && selRef.current.length > 0) select([]);
    interactionRef.current = {
      type: 'marquee',
      start: world,
      additive: e.shiftKey,
      base: e.shiftKey ? selRef.current : [],
    };
  };

  /** Bucket fill: colours the topmost fillable shape under the pointer. */
  const paint = (world: Vec) => {
    const tol = 5 / vpRef.current.zoom;
    const target = [...shapesRef.current]
      .reverse()
      .find(
        (s) =>
          !['frame', 'embed', 'image', 'arrow'].includes(s.kind) &&
          (insideClosedPath(s, world) ||
            (s.kind !== 'line' && s.kind !== 'draw' && pointInShape(s, world, tol))),
      );
    if (!target || target.locked) return;
    mutate('Fill', () => client.updateShape(target.id, { fill: bucketColor }));
  };

  /** Abandons the gesture in progress and puts back anything it had already changed. */
  const cancelInteraction = () => {
    const it = interactionRef.current;
    interactionRef.current = null;
    setBindHint([]);
    if (it && 'tx' in it) {
      const ids = 'ids' in it ? it.ids : [it.id];
      const copies = ids.filter((id) => !it.tx.has(id));
      if (copies.length) client.deleteShapes(copies);
      client.updateShapes(
        ids.flatMap((id) => {
          const o = it.tx.get(id);
          if (!o) return [];
          const { x, y, width, height, rotation, points, fontSize, src } = o;
          const { startBinding, endBinding } = o;
          return [
            {
              id,
              patch: {
                x,
                y,
                width,
                height,
                rotation,
                points,
                fontSize,
                src,
                startBinding,
                endBinding,
              },
            },
          ];
        }),
      );
    }
    if (it?.type === 'laser') client.setLaser(null);
    setDraft(null);
    setMarquee(null);
    setLasso(null);
    setGuides([]);
    setErasing(new Set());
    setPanning(false);
  };

  const beginToolGesture = (t: Tool, world: Vec, screen: Vec) => {
    if (!canEditRef.current) return;
    if (CREATE_TOOLS.has(t)) {
      interactionRef.current = { type: 'create', tool: t, start: world, startScreen: screen };
    } else if (t === 'line' || t === 'arrow') {
      interactionRef.current = {
        type: 'line',
        tool: t,
        start: world,
        startScreen: screen,
        end: world,
      };
    } else if (t === 'bucket') {
      paint(world);
    } else if (t === 'draw' || t === 'magic') {
      interactionRef.current = { type: 'draw', points: [world], magic: t === 'magic' };
      setDraft(
        blankShape({
          kind: 'draw',
          ...boxFromWorldPoints([world, world]),
          stroke: styleRef.current.stroke,
          strokeWidth: styleRef.current.strokeWidth,
          strokeStyle: styleRef.current.strokeStyle,
          opacity: styleRef.current.opacity,
        }),
      );
    } else if (t === 'eraser') {
      const hit = hitTest(world);
      const set = new Set<string>();
      if (hit && !hit.locked) set.add(hit.id);
      interactionRef.current = { type: 'erase', hit: set, lastWorld: world };
      setErasing(new Set(set));
      setEraserCursor(screen);
      pushEraserPoint(screen);
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const screen = localPoint(e);
    const world = screenToWorld(vpRef.current, screen);

    if (e.button === 2) {
      const hit = hitTest(world);
      if (hit && !selRef.current.includes(hit.id)) select([hit.id]);
      else if (!hit && selRef.current.length > 0) select([]);
      return;
    }

    pointersRef.current.set(e.pointerId, screen);
    setActiveEmbed(null);
    if (pointersRef.current.size === 2) {
      cancelInteraction();
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = {
        dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1,
        mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 },
      };
      return;
    }
    if (pointersRef.current.size > 2) return;

    el.setPointerCapture(e.pointerId);
    autoFitRef.current = false;
    cancelAnim();
    if (editingRef.current) commitEdit();

    const t = toolRef.current;
    if (e.button === 1 || t === 'hand' || spaceRef.current) {
      interactionRef.current = { type: 'pan', start: screen, vp: vpRef.current };
      setPanning(true);
      return;
    }
    if (t === 'laser') {
      laserStrokesRef.current.push([]);
      interactionRef.current = { type: 'laser' };
      client.setPointer(world);
      client.setLaser(Date.now());
      pushLaserPoint(world);
    } else if (t === 'lasso') {
      const onHandle = canEditRef.current && hitHandle(currentFrameHandles(), screen);
      const hit = hitTest(world);
      // Dragging something already selected moves it; anywhere else starts a new loop.
      if (onHandle || (hit && selRef.current.includes(hit.id) && !e.shiftKey))
        beginSelectGesture(world, screen, e);
      else {
        if (!e.shiftKey) select([]);
        interactionRef.current = {
          type: 'lasso',
          points: [world],
          base: e.shiftKey ? selRef.current : [],
        };
      }
    } else if (t === 'select') beginSelectGesture(world, screen, e);
    else beginToolGesture(t, world, screen);
  };

  const processMove = (input: MoveInput) => {
    const it = interactionRef.current;
    const zoom = vpRef.current.zoom;
    const { screen, world } = input;
    const cfg = settingsRef.current;

    if (!it) {
      // Show what an arrow would attach to before the drag starts.
      const drawing = toolRef.current === 'arrow' || toolRef.current === 'line';
      const placing = pathRef.current;
      if (placing) {
        const last = placing.pts[placing.pts.length - 1]!;
        previewPath(input.shift ? snapAngle(last, world, 15) : world, input.mod);
      } else if (drawing && !panning && canEditRef.current) {
        const next = input.mod ? '' : bindingAt(shapesRef.current, world, 14 / zoom);
        setBindHint((prev) => ((prev[0] ?? '') === next ? prev : next ? [next] : []));
      } else if (toolRef.current === 'select' && !panning) {
        const hit = hitTest(world);
        const next = hit?.id ?? null;
        setHoverId((prev) => (prev === next ? prev : next));
        const handle = canEditRef.current ? hitHandle(currentFrameHandles(), screen) : null;
        let cursor = hit && canEditRef.current && !hit.locked ? 'move' : 'default';
        if (handle) {
          cursor =
            handle.target.kind === 'resize'
              ? HANDLE_CURSORS[handle.target.handle]
              : handle.target.kind === 'rotate'
                ? 'grab'
                : 'crosshair';
        }
        setHoverCursor((prev) => (prev === cursor ? prev : cursor));
      } else if (toolRef.current === 'eraser' && !panning) {
        setEraserCursor(screen);
      }
      return;
    }

    switch (it.type) {
      case 'pan':
        setVp({
          ...it.vp,
          x: it.vp.x + (screen.x - it.start.x),
          y: it.vp.y + (screen.y - it.start.y),
        });
        break;

      case 'move': {
        if (!it.moved) {
          if (Math.hypot(screen.x - it.startScreen.x, screen.y - it.startScreen.y) < 3) break;
          it.moved = true;
          // Dragging an arrow away from an element that stays put disconnects that end.
          const moving = new Set(it.ids);
          const detach = client.getShapes().flatMap((s) => {
            if (!moving.has(s.id)) return [];
            const patch: CanvasShapePatch = {};
            if (s.startBinding && !moving.has(bindingTarget(s.startBinding)))
              patch.startBinding = '';
            if (s.endBinding && !moving.has(bindingTarget(s.endBinding))) patch.endBinding = '';
            if (Object.keys(patch).length === 0) return [];
            const { width, height, points } = s;
            return [{ id: s.id, patch: { ...patch, width, height, points } }];
          });
          client.updateShapes(detach);
        }
        let dx = world.x - it.startWorld.x;
        let dy = world.y - it.startWorld.y;
        if (input.shift) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        if (cfg.snap) {
          dx = snapValue(it.bounds.x + dx, SNAP_SIZE) - it.bounds.x;
          dy = snapValue(it.bounds.y + dy, SNAP_SIZE) - it.bounds.y;
        } else if (cfg.guides && !input.mod) {
          const r = computeSnap(
            {
              x: it.bounds.x + dx,
              y: it.bounds.y + dy,
              width: it.bounds.width,
              height: it.bounds.height,
            },
            it.others,
            6 / zoom,
          );
          dx += r.dx;
          dy += r.dy;
          setGuides(r.guides);
        }
        dx = Math.round(dx);
        dy = Math.round(dy);
        client.updateShapes(
          it.ids.map((id) => {
            const o = it.orig.get(id)!;
            return { id, patch: { x: o.x + dx, y: o.y + dy } };
          }),
        );
        break;
      }

      case 'resize': {
        let pt = world;
        if (cfg.snap) pt = { x: snapValue(pt.x, SNAP_SIZE), y: snapValue(pt.y, SNAP_SIZE) };
        const o = it.orig;
        if (o.kind === 'text') {
          const side = it.handle === 'e' || it.handle === 'w';
          const r = resizeFromHandle(o, it.handle, pt, { keepAspect: !side, minSize: 16 });
          const scale = side ? 1 : r.height / o.height;
          const fontSize = Math.round(Math.min(400, Math.max(8, o.fontSize * scale)));
          const next = {
            ...o,
            fontSize,
            src: side ? '' : o.src,
            width: side ? Math.max(40, r.width) : (o.width * fontSize) / o.fontSize,
          };
          const box = textBox(next, o.text);
          client.updateShape(o.id, {
            fontSize,
            src: next.src,
            x: Math.round(it.handle.includes('w') ? r.x + r.width - box.width : r.x),
            y: Math.round(it.handle.includes('n') ? r.y + r.height - box.height : r.y),
            width: Math.round(box.width),
            height: Math.round(box.height),
          });
          break;
        }
        const media = o.kind === 'image' || o.kind === 'icon';
        const r = resizeFromHandle(o, it.handle, pt, {
          keepAspect: media ? !input.shift : input.shift,
          fromCenter: input.alt,
          minSize: 12,
        });
        const patch: CanvasShapePatch = {
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
        client.updateShape(o.id, patch);
        break;
      }

      case 'resizeGroup': {
        let pt = world;
        if (cfg.snap) pt = { x: snapValue(pt.x, SNAP_SIZE), y: snapValue(pt.y, SNAP_SIZE) };
        const nb = resizeFromHandle(it.bounds, it.handle, pt, {
          keepAspect: input.shift,
          minSize: 24,
        });
        client.updateShapes(
          it.ids.map((id) => {
            const o = it.orig.get(id)!;
            const b = transformBox(
              { x: o.x, y: o.y, width: o.width, height: o.height },
              it.bounds,
              nb,
            );
            const fontSize =
              o.kind === 'text'
                ? Math.round(Math.min(400, Math.max(8, (o.fontSize * b.height) / o.height)))
                : o.fontSize;
            return {
              id,
              patch: {
                fontSize,
                x: Math.round(b.x),
                y: Math.round(b.y),
                width: Math.round(b.width),
                height: Math.round(b.height),
              },
            };
          }),
        );
        break;
      }

      case 'rotate': {
        const angle = Math.atan2(world.y - it.center.y, world.x - it.center.x);
        let rot = it.orig.rotation + ((angle - it.startAngle) * 180) / Math.PI;
        if (input.shift) rot = Math.round(rot / 15) * 15;
        client.updateShape(it.id, { rotation: Math.round(normalizeAngle(rot)) });
        break;
      }

      case 'vertex': {
        // A click on a midpoint adds nothing; it has to be dragged.
        const from = it.insertAt;
        const current = client.getShapes().find((s) => s.id === it.id);
        if (from && current?.points === it.orig.points) {
          if (Math.hypot(screen.x - from.x, screen.y - from.y) < 3) break;
        }
        const pts = worldPoints(it.orig);
        let pt = world;
        if (input.shift) {
          const anchor = pts[it.index === 0 ? 1 : it.index - 1] ?? pts[0]!;
          pt = snapAngle(anchor, pt, 15);
        } else if (cfg.snap) {
          pt = { x: snapValue(pt.x, SNAP_SIZE), y: snapValue(pt.y, SNAP_SIZE) };
        }
        pts.splice(it.index, from ? 0 : 1, pt);
        const patch: CanvasShapePatch = boxFromWorldPoints(pts);
        if (from) patch.src = 'curve';
        const isEnd = it.index === 0 || it.index === pts.length - 1;
        if (isEnd && (it.orig.kind === 'arrow' || it.orig.kind === 'line')) {
          // Ctrl/Cmd places the end freely.
          const binding = input.mod ? '' : bindingAt(client.getShapes(), pt, 14 / zoom);
          patch[it.index === 0 ? 'startBinding' : 'endBinding'] = binding;
          setBindHint(binding ? [binding] : []);
        }
        client.updateShape(it.id, patch);
        break;
      }

      case 'marquee': {
        const rect = rectFromPoints(it.start, world);
        setMarquee(rect);
        const hits = shapesRef.current
          .filter((s) => {
            const b = boxBounds(s);
            if (s.locked || !rectsIntersect(b, rect)) return false;
            // Drawing a marquee inside a frame shouldn't grab the frame itself.
            if (s.kind !== 'frame') return true;
            return (
              b.x >= rect.x &&
              b.y >= rect.y &&
              b.x + b.width <= rect.x + rect.width &&
              b.y + b.height <= rect.y + rect.height
            );
          })
          .map((s) => s.id);
        const ids = it.additive ? [...new Set([...it.base, ...hits])] : hits;
        if (!sameIds(ids, selRef.current)) select(ids);
        break;
      }

      case 'create': {
        const dist = Math.hypot(screen.x - it.startScreen.x, screen.y - it.startScreen.y);
        const tooSmall =
          it.tool === 'text' ? Math.abs(screen.x - it.startScreen.x) < TEXT_DRAG_PX : dist < 4;
        if (tooSmall) {
          setDraft(null);
          break;
        }
        const kind = it.tool as BoxKind;
        const box = dragBox(it.start, world, input.shift && kind !== 'text', input.alt);
        if (kind === 'text' || kind === 'frame') {
          setDraft(
            blankShape({
              kind: 'rect',
              ...box,
              fill: 'transparent',
              stroke: '#2f4de0',
              strokeWidth: 1.5,
              strokeStyle: 'dashed',
              radius: 4,
            }),
          );
        } else {
          setDraft(
            blankShape({ ...specFor(kind, box, styleRef.current) } as Partial<CanvasShape> & {
              kind: CanvasShape['kind'];
            }),
          );
        }
        break;
      }

      case 'line': {
        const placing = pathRef.current;
        if (placing) {
          const last = placing.pts[placing.pts.length - 1]!;
          previewPath(input.shift ? snapAngle(last, world, 15) : world, input.mod);
          break;
        }
        it.end = input.shift ? snapAngle(it.start, world, 15) : world;
        if (Math.hypot(it.end.x - it.start.x, it.end.y - it.start.y) * zoom < 3) {
          setDraft(null);
          break;
        }
        const st = styleRef.current;
        const binds = input.mod ? { startBinding: '', endBinding: '' } : connect(it.start, it.end);
        setBindHint([binds.startBinding, binds.endBinding].filter(Boolean));
        const preview = blankShape({
          ...binds,
          kind: it.tool,
          ...boxFromWorldPoints([it.start, it.end]),
          stroke: st.stroke,
          strokeWidth: st.strokeWidth,
          strokeStyle: st.strokeStyle,
          opacity: st.opacity,
        });
        setDraft(resolveConnectors([...shapesRef.current, preview]).at(-1)!);
        break;
      }

      case 'draw': {
        const last = it.points[it.points.length - 1]!;
        if (Math.hypot(world.x - last.x, world.y - last.y) * zoom >= 1.2) it.points.push(world);
        const st = styleRef.current;
        setDraft(
          blankShape({
            kind: 'draw',
            ...boxFromWorldPoints(
              it.points.length > 1 ? it.points : [it.points[0]!, it.points[0]!],
            ),
            stroke: st.stroke,
            strokeWidth: st.strokeWidth,
            strokeStyle: st.strokeStyle,
            opacity: st.opacity,
          }),
        );
        break;
      }

      case 'laser':
        // Points are added in onPointerMove, so none are lost between frames.
        break;

      case 'lasso': {
        it.points.push(world);
        setLasso([...it.points]);
        const ids = [...new Set([...it.base, ...lassoHits(shapesRef.current, it.points)])];
        if (!sameIds(ids, selRef.current)) select(ids);
        break;
      }

      case 'erase': {
        setEraserCursor(screen);
        pushEraserPoint(screen);
        const dx = world.x - it.lastWorld.x;
        const dy = world.y - it.lastWorld.y;
        const steps = Math.max(1, Math.min(20, Math.ceil((Math.hypot(dx, dy) * zoom) / 12)));
        let changed = false;
        for (let i = 1; i <= steps; i += 1) {
          const sample = {
            x: it.lastWorld.x + (dx * i) / steps,
            y: it.lastWorld.y + (dy * i) / steps,
          };
          const hit = hitTest(sample, it.hit);
          if (hit) {
            it.hit.add(hit.id);
            changed = true;
          }
        }
        it.lastWorld = world;
        if (changed) setErasing(new Set(it.hit));
        break;
      }
    }
  };

  const flushMove = () => {
    frameRef.current = null;
    const input = pendingMoveRef.current;
    pendingMoveRef.current = null;
    if (input) {
      lastWorldRef.current = input.world;
      client.setPointer(input.world);
      processMove(input);
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const screen = localPoint(e);
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, screen);

    if (pinchRef.current && pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1;
      const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
      const prev = pinchRef.current;
      const v = vpRef.current;
      const zoomed = zoomAt(v, mid, v.zoom * (dist / prev.dist));
      setVp({ ...zoomed, x: zoomed.x + (mid.x - prev.mid.x), y: zoomed.y + (mid.y - prev.mid.y) });
      pinchRef.current = { dist, mid };
      return;
    }

    if (interactionRef.current?.type === 'laser') {
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const ev of events.length ? events : [e.nativeEvent])
        pushLaserPoint(screenToWorld(vpRef.current, localPoint(ev)));
    }

    pendingMoveRef.current = {
      screen,
      world: screenToWorld(vpRef.current, screen),
      shift: e.shiftKey,
      alt: e.altKey,
      mod: e.metaKey || e.ctrlKey,
    };
    if (frameRef.current === null) frameRef.current = requestAnimationFrame(flushMove);
  };

  const finishInteraction = (it: Interaction, input: MoveInput) => {
    const { screen, world } = input;
    setBindHint([]);
    switch (it.type) {
      case 'pan':
        setPanning(false);
        break;

      case 'move':
        setGuides([]);
        if (it.moved || it.ids.some((id) => !it.tx.has(id))) {
          recordTx(it.ids.length > 1 ? 'Move items' : 'Move', it.tx, it.ids);
        } else if (it.narrowTo) {
          select([it.narrowTo]);
        }
        break;

      case 'resize':
      case 'rotate':
      case 'vertex':
        recordTx(it.type === 'rotate' ? 'Rotate' : 'Resize', it.tx, [it.id]);
        break;

      case 'resizeGroup':
        recordTx('Resize items', it.tx, it.ids);
        break;

      case 'marquee':
        setMarquee(null);
        break;

      case 'lasso':
        setLasso(null);
        break;

      case 'laser':
        client.setLaser(null);
        break;

      case 'create': {
        setDraft(null);
        const kind = it.tool as BoxKind;
        const dist = Math.hypot(screen.x - it.startScreen.x, screen.y - it.startScreen.y);
        if (kind === 'text') {
          const under = hitTest(it.start);
          if (Math.abs(screen.x - it.startScreen.x) >= TEXT_DRAG_PX) {
            const box = rectFromPoints(it.start, world);
            startText({ x: box.x, y: it.start.y }, under, Math.max(60, box.width));
          } else if (under?.kind === 'text') beginEdit(under.id);
          else startText(it.start, under);
          if (!toolLockedRef.current) resetToSelect();
          break;
        }
        let box: Rect;
        if (dist < 4) {
          const d = DEFAULT_SIZE[kind]!;
          box = { x: world.x - d.w / 2, y: world.y - d.h / 2, width: d.w, height: d.h };
        } else {
          box = dragBox(it.start, world, input.shift, input.alt);
          box.width = Math.max(box.width, 12);
          box.height = Math.max(box.height, 12);
        }
        if (settingsRef.current.snap) {
          box = {
            x: snapValue(box.x, SNAP_SIZE),
            y: snapValue(box.y, SNAP_SIZE),
            width: Math.max(SNAP_SIZE, snapValue(box.width, SNAP_SIZE)),
            height: Math.max(SNAP_SIZE, snapValue(box.height, SNAP_SIZE)),
          };
        }
        const drawStyle =
          settingsRef.current.boardMode === 'sketch' && styleRef.current.fontFamily === 'sans'
            ? { ...styleRef.current, fontFamily: 'hand' as const }
            : styleRef.current;
        const spec = specFor(kind, box, drawStyle);
        if (kind === 'frame') {
          const count = shapesRef.current.filter((s) => s.kind === 'frame').length;
          Object.assign(spec, {
            text: `Frame ${count + 1}`,
            fill: 'transparent',
            stroke: 'auto',
            strokeWidth: 1.5,
            strokeStyle: 'solid',
            radius: 8,
            fontFamily: 'sans',
            fontSize: 14,
            textAlign: 'left',
          });
        }
        const before = snapshotShapes(client.getShapes());
        const [created] = client.createShapes([spec]);
        if (!created) break;
        // Frames sit behind their contents.
        if (kind === 'frame') client.reorder([created.id], 'back');
        if (settingsRef.current.randomColors) {
          const next = randomStyle(styleRef.current);
          styleRef.current = next;
          setStyle(next);
        }
        select([created.id]);
        if (kind === 'sticky') {
          pendingCreateRef.current = { id: created.id, before };
          beginEdit(created.id);
        } else {
          recordTx(`Add ${kind}`, before, [created.id]);
        }
        if (!toolLockedRef.current) resetToSelect();
        break;
      }

      case 'line': {
        const zoomNow = vpRef.current.zoom;
        const path = pathRef.current;
        if (path) {
          const last = path.pts[path.pts.length - 1]!;
          const point = input.shift ? snapAngle(last, world, 15) : world;
          // Clicking the last point again (or double-clicking) finishes the path.
          if (Math.hypot(point.x - last.x, point.y - last.y) * zoomNow < 8) finishPath(input.mod);
          else {
            path.pts.push(point);
            previewPath(point, input.mod);
          }
          break;
        }
        const end = it.end;
        if (Math.hypot(end.x - it.start.x, end.y - it.start.y) * zoomNow < 6) {
          // A click without a drag starts placing points one by one.
          pathRef.current = { tool: it.tool, pts: [it.start] };
          break;
        }
        setDraft(null);
        createLine(it.tool, [it.start, end], input.mod);
        break;
      }

      case 'draw': {
        setDraft(null);
        const pts = simplifyPath(it.points, 0.6 / vpRef.current.zoom);
        const use = pts.length > 1 ? pts : [pts[0]!, { x: pts[0]!.x + 0.01, y: pts[0]!.y }];
        const found = it.magic ? recognizeShape(it.points) : null;
        const unit = { x: 0, y: 0, width: 1, height: 1 };
        const spec = !found
          ? specFor('draw', unit, styleRef.current, boxFromWorldPoints(use))
          : 'from' in found
            ? specFor(
                found.kind,
                unit,
                styleRef.current,
                boxFromWorldPoints([found.from, found.to]),
              )
            : found.kind === 'triangle'
              ? { ...specFor('shape', found.box, styleRef.current), src: 'triangle' }
              : specFor(found.kind, found.box, styleRef.current);
        const before = snapshotShapes(client.getShapes());
        const [created] = client.createShapes([spec]);
        if (created) {
          recordTx('Draw', before, [created.id]);
          if (settingsRef.current.randomColors) {
            const next = randomStyle(styleRef.current);
            styleRef.current = next;
            setStyle(next);
          }
        }
        break;
      }

      case 'erase': {
        setErasing(new Set());
        const ids = [...it.hit];
        if (ids.length > 0) {
          mutate('Erase', () => client.deleteShapes(ids));
          select(selRef.current.filter((id) => !it.hit.has(id)));
        }
        break;
      }
    }
  };

  const endPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const wasPinching = pinchRef.current !== null;
    pointersRef.current.delete(e.pointerId);
    if (wasPinching) {
      if (pointersRef.current.size < 2) pinchRef.current = null;
      return;
    }
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const screen = localPoint(e);
    const input: MoveInput = pendingMoveRef.current ?? {
      screen,
      world: screenToWorld(vpRef.current, screen),
      shift: e.shiftKey,
      alt: e.altKey,
      mod: e.metaKey || e.ctrlKey,
    };
    if (pendingMoveRef.current) processMove(input);
    pendingMoveRef.current = null;
    const it = interactionRef.current;
    interactionRef.current = null;
    try {
      containerRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* capture may already be gone */
    }
    if (it)
      finishInteraction(it, { ...input, screen, world: screenToWorld(vpRef.current, screen) });
  };

  /**
   * Starts a new text exactly where the person clicked: the caret is vertically centred on the
   * pointer. With `width`, the text wraps inside it; without, it grows as they type.
   */
  const startText = (at: Vec, under: CanvasShape | null, width?: number) => {
    const cur = styleRef.current;
    const drawStyle =
      settingsRef.current.boardMode === 'sketch' && cur.fontFamily === 'sans'
        ? { ...cur, fontFamily: 'hand' as const }
        : cur;
    const spec = specFor('text', { x: 0, y: 0, width: width ?? 24, height: 1 }, drawStyle);
    const fontSize = spec.fontSize ?? 20;
    const height = fitTextHeight(
      { width: width ?? 200, fontSize, fontFamily: spec.fontFamily ?? 'sans' },
      '',
    );
    Object.assign(spec, {
      x: Math.round(at.x - TEXT_PADDING),
      y: Math.round(at.y - height / 2),
      height,
      src: width ? '' : 'auto',
    });
    // Keep the text readable when it is placed on a filled shape.
    const tinted = under && under.fill !== 'transparent' && spec.color === 'auto' ? under : null;
    if (tinted) spec.color = resolveColors({ ...tinted, color: 'auto' }, false).text;
    const before = snapshotShapes(client.getShapes());
    const [created] = client.createShapes([spec]);
    if (!created) return;
    pendingCreateRef.current = {
      id: created.id,
      before,
      host: tinted ? boxBounds(tinted) : undefined,
    };
    beginEdit(created.id);
  };

  const onDoubleClick = (
    e: ReactPointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>,
  ) => {
    // The double-click that finished a path must not also open a text editor.
    if (toolRef.current !== 'select' || Date.now() - pathDoneRef.current < 500) return;
    const world = screenToWorld(vpRef.current, localPoint(e));
    const hit = hitTest(world);
    if (hit?.kind === 'embed') {
      const info = parseEmbed(hit.src);
      if (info?.frameUrl) setActiveEmbed(hit.id);
      else if (info) window.open(info.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (!canEditRef.current) return;
    // Existing text, notes, frame names and labelled shapes are edited in place.
    if (hit && TEXTUAL_KINDS.has(hit.kind)) {
      if (hit.text || ['text', 'sticky', 'frame', 'arrow', 'line'].includes(hit.kind)) {
        beginEdit(hit.id);
        return;
      }
    }
    startText(world, hit);
  };

  /* ------------------------------------------------------------------------------------------ */
  /* Drag and drop                                                                                */
  /* ------------------------------------------------------------------------------------------ */
  const acceptsDrop = (dt: DataTransfer) =>
    dt.types.includes(DND_ASSET) || dt.types.includes(DND_TEMPLATE) || dt.types.includes('Files');

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!canEditRef.current || !acceptsDrop(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropActive(true);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    setDropActive(false);
    if (!canEditRef.current) return;
    const world = screenToWorld(vpRef.current, localPoint(e));
    const asset = e.dataTransfer.getData(DND_ASSET);
    const template = e.dataTransfer.getData(DND_TEMPLATE);
    if (asset) {
      e.preventDefault();
      insertAsset(asset, world);
    } else if (template) {
      e.preventDefault();
      insertTemplate(template, world);
    } else if (e.dataTransfer.files.length > 0) {
      e.preventDefault();
      [...e.dataTransfer.files]
        .filter((f) => f.type.startsWith('image/'))
        .slice(0, 6)
        .forEach((file, i) => void uploadImage(file, { x: world.x + i * 28, y: world.y + i * 28 }));
    }
  };

  /* ------------------------------------------------------------------------------------------ */
  /* Global listeners (keyboard, clipboard, wheel) go through a ref so they never go stale        */
  /* ------------------------------------------------------------------------------------------ */
  const modalOpen = () => document.querySelector('[role="dialog"]') !== null;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || isTypingTarget(e.target) || modalOpen()) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const k = key.toLowerCase();

    if (key === ' ') {
      e.preventDefault();
      if (!spaceRef.current) {
        spaceRef.current = true;
        setSpaceDown(true);
      }
      return;
    }

    if (mod) {
      switch (e.code) {
        case 'KeyZ':
          e.preventDefault();
          runHistory(e.shiftKey ? 'redo' : 'undo');
          return;
        case 'KeyY':
          e.preventDefault();
          runHistory('redo');
          return;
        case 'KeyA':
          e.preventDefault();
          selectAll();
          return;
        case 'KeyD':
          e.preventDefault();
          duplicateSelection();
          return;
        case 'KeyC':
          // Plain Ctrl/Cmd+C is handled by the copy event.
          if (e.altKey) {
            e.preventDefault();
            copyStyle();
          }
          return;
        case 'KeyV':
          if (e.altKey) {
            e.preventDefault();
            if (copiedStyleRef.current) applyPatch(copiedStyleRef.current);
          }
          return;
        case 'KeyG':
          e.preventDefault();
          setGroup(!e.shiftKey);
          return;
        case 'KeyL':
          if (e.shiftKey) {
            e.preventDefault();
            toggleLock();
          }
          return;
        case 'BracketRight':
          e.preventDefault();
          reorder(e.shiftKey ? 'front' : 'forward');
          return;
        case 'BracketLeft':
          e.preventDefault();
          reorder(e.shiftKey ? 'back' : 'backward');
          return;
        case 'Equal':
        case 'NumpadAdd':
          e.preventDefault();
          zoomBy(1.25);
          return;
        case 'Minus':
        case 'NumpadSubtract':
          e.preventDefault();
          zoomBy(0.8);
          return;
        case 'Digit0':
        case 'Numpad0':
          e.preventDefault();
          zoomTo100();
          return;
        case 'Quote':
          e.preventDefault();
          updateSettings({ grid: !settingsRef.current.grid });
          return;
        default:
          return;
      }
    }

    if (pathRef.current && (key === 'Escape' || key === 'Enter')) {
      e.preventDefault();
      finishPath();
      return;
    }
    if (key === 'Escape') {
      setActiveEmbed(null);
      if (interactionRef.current) {
        cancelInteraction();
      } else if (selRef.current.length > 0) select([]);
      else if (toolRef.current !== 'select') setTool('select');
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if (key === 'Enter') {
      const only = selRef.current.length === 1 ? byIdNow(selRef.current[0]!) : null;
      if (only && TEXTUAL_KINDS.has(only.kind)) {
        e.preventDefault();
        beginEdit(only.id);
      }
      return;
    }
    if (key.startsWith('Arrow')) {
      if (selRef.current.length === 0) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      nudge(
        key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0,
        key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0,
      );
      return;
    }
    if (key === '?') {
      setShortcutsOpen(true);
      return;
    }
    if (e.shiftKey && e.code === 'Digit1') {
      e.preventDefault();
      fitAll();
      return;
    }
    if (e.shiftKey && e.code === 'Digit2') {
      e.preventDefault();
      fitSelection();
      return;
    }
    if (e.shiftKey && !e.altKey && (k === 'h' || k === 'v') && selRef.current.length > 0) {
      e.preventDefault();
      flip(k === 'h' ? 'x' : 'y');
      return;
    }
    if (e.shiftKey && !e.altKey && k === 'x') {
      if (canEditRef.current) handleToolChange('magic');
      return;
    }
    if (e.shiftKey && !e.altKey && k === 'b') {
      const order: BoardMode[] = ['clean', 'sketch', 'chalkboard'];
      const nextMode = order[(order.indexOf(settingsRef.current.boardMode) + 1) % order.length]!;
      updateSettings({ boardMode: nextMode });
      return;
    }
    if (e.altKey || e.shiftKey) return;
    if (k === 'q') {
      if (canEditRef.current) setToolLocked((v) => !v);
      return;
    }
    if (k === 'g') {
      updateSettings({ grid: !settingsRef.current.grid });
      return;
    }
    if (k === 'm') {
      updateSettings({ monochrome: !settingsRef.current.monochrome });
      return;
    }
    if (k === 'c') {
      updateSettings({ randomColors: !settingsRef.current.randomColors });
      return;
    }
    const next = TOOL_BY_KEY.get(k);
    if (next) {
      const def = TOOLS.find((t) => t.id === next)!;
      if (def.edits && !canEditRef.current) return;
      handleToolChange(next);
    }
  };

  const byIdNow = (id: string) => client.getShapes().find((s) => s.id === id) ?? null;

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ') {
      spaceRef.current = false;
      setSpaceDown(false);
    }
  };

  const onCopy = (e: ClipboardEvent) => {
    if (isTypingTarget(e.target) || modalOpen() || selRef.current.length === 0) return;
    e.preventDefault();
    copySelection(e.clipboardData);
  };
  const onCut = (e: ClipboardEvent) => {
    if (
      isTypingTarget(e.target) ||
      modalOpen() ||
      selRef.current.length === 0 ||
      !canEditRef.current
    )
      return;
    e.preventDefault();
    if (copySelection(e.clipboardData)) deleteSelection(true);
  };
  const onPaste = (e: ClipboardEvent) => {
    if (isTypingTarget(e.target) || modalOpen() || !canEditRef.current) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (files.length > 0) {
      e.preventDefault();
      files.slice(0, 4).forEach((f) => void uploadImage(f));
      return;
    }
    const specs = parseClipboard(e.clipboardData?.getData('text/plain') ?? '');
    if (specs) {
      e.preventDefault();
      pasteSpecs(specs);
      return;
    }
    // A pasted video or design link becomes a live embed.
    const embed = parseEmbed(e.clipboardData?.getData('text/plain') ?? '');
    if (embed?.frameUrl) {
      e.preventDefault();
      insertEmbed(embed.url);
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    autoFitRef.current = false;
    cancelAnim();
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const focal = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const v = vpRef.current;
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (e.ctrlKey || e.metaKey || settingsRef.current.scrollZoom) {
      const k = e.ctrlKey && Math.abs(delta) < 40 ? 0.01 : 0.0025;
      setVp(zoomAt(v, focal, v.zoom * Math.exp(-delta * k)));
    } else {
      const horizontal = e.shiftKey && e.deltaX === 0;
      setVp({ ...v, x: v.x - (horizontal ? delta : e.deltaX), y: v.y - (horizontal ? 0 : delta) });
    }
  };

  const listeners = useRef({ onKeyDown, onKeyUp, onCopy, onCut, onPaste, onWheel });
  listeners.current = { onKeyDown, onKeyUp, onCopy, onCut, onPaste, onWheel };

  useEffect(() => {
    const down = (e: KeyboardEvent) => listeners.current.onKeyDown(e);
    const up = (e: KeyboardEvent) => listeners.current.onKeyUp(e);
    const copy = (e: ClipboardEvent) => listeners.current.onCopy(e);
    const cut = (e: ClipboardEvent) => listeners.current.onCut(e);
    const paste = (e: ClipboardEvent) => listeners.current.onPaste(e);
    const blur = () => {
      spaceRef.current = false;
      setSpaceDown(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('copy', copy);
    window.addEventListener('cut', cut);
    window.addEventListener('paste', paste);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('copy', copy);
      window.removeEventListener('cut', cut);
      window.removeEventListener('paste', paste);
      window.removeEventListener('blur', blur);
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => listeners.current.onWheel(e);
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, []);

  /* ------------------------------------------------------------------------------------------ */
  /* Lifecycle effects                                                                            */
  /* ------------------------------------------------------------------------------------------ */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const apply = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Restore settings once.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw)
        setSettingsState({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<CanvasSettings>) });
    } catch {
      /* ignore corrupt settings */
    }
  }, []);
  const updateSettings = (patch: Partial<CanvasSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettingsState(next);
    if (patch.randomColors) {
      const nextStyle = randomStyle(styleRef.current);
      styleRef.current = nextStyle;
      setStyle(nextStyle);
    }
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  // First layout: restore the last view of this canvas, otherwise fit the content.
  useEffect(() => {
    if (initializedRef.current || size.width === 0) return;
    initializedRef.current = true;
    try {
      const saved = localStorage.getItem(`${VIEWPORT_KEY}${docId}`);
      if (saved) {
        const v = JSON.parse(saved) as Viewport;
        if ([v.x, v.y, v.zoom].every(Number.isFinite)) {
          autoFitRef.current = false;
          setVp({ x: v.x, y: v.y, zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom)) });
          return;
        }
      }
    } catch {
      /* fall through to fit */
    }
    fitBounds(boundsOf(shapesRef.current), false, 1);
  }, [size.width, docId, fitBounds, setVp]);

  // Shapes usually arrive from the server just after mount; fit once if the user has not moved yet.
  useEffect(() => {
    if (!initializedRef.current || !autoFitRef.current || shapes.length === 0) return;
    fitBounds(boundsOf(shapes), false, 1);
    autoFitRef.current = false;
  }, [shapes, fitBounds]);

  useEffect(() => {
    if (!initializedRef.current) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(`${VIEWPORT_KEY}${docId}`, JSON.stringify(vp));
      } catch {
        /* storage unavailable */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [vp, docId]);

  // Drop selection of shapes that disappeared (deleted by someone else, or undone).
  useEffect(() => {
    const alive = new Set(shapes.map((s) => s.id));
    const kept = selRef.current.filter((id) => alive.has(id));
    if (kept.length !== selRef.current.length) select(kept);
    if (editingRef.current && !alive.has(editingRef.current)) {
      editingRef.current = null;
      setEditingId(null);
    }
  }, [shapes, select]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      if (eraserTimerRef.current !== null) clearInterval(eraserTimerRef.current);
      if (laserFrameRef.current !== null) cancelAnimationFrame(laserFrameRef.current);
      cancelAnim();
    },
    [cancelAnim],
  );

  // Viewers cannot keep an edit tool active.
  useEffect(() => {
    if (!canEdit && TOOLS.find((t) => t.id === toolRef.current)?.edits) setTool('select');
  }, [canEdit]);

  /* ------------------------------------------------------------------------------------------ */
  /* Derived render values                                                                        */
  /* ------------------------------------------------------------------------------------------ */
  function handleToolChange(next: Tool) {
    if (next === 'image') {
      openFilePicker();
      return;
    }
    if (next === 'embed') {
      setEmbedOpen(true);
      return;
    }
    setTool(next);
  }

  // A highlight left from hovering must not outlive the tool.
  useEffect(() => setBindHint([]), [tool]);

  const frame = useMemo(() => selectionFrame(selected, vp, canEdit), [selected, vp, canEdit]);
  const editing = editingId ? (byId.get(editingId) ?? null) : null;
  const editingShape =
    editing?.kind === 'text'
      ? { ...editing, ...textBox(editing, editValue) }
      : editing?.kind === 'arrow' || editing?.kind === 'line'
        ? { ...editing, text: editValue }
        : editing;
  // On phones the panel would cover the board, so it only opens on request there.
  const autoPanel = size.width >= 640;
  const propsVisible =
    panelMode === 'open' ||
    (panelMode === 'auto' &&
      autoPanel &&
      (selected.length > 0 ||
        CREATE_TOOLS.has(tool) ||
        tool === 'line' ||
        tool === 'arrow' ||
        tool === 'draw' ||
        tool === 'magic'));
  const gridStep = pickGridStep(vp.zoom, GRID_SIZE);
  const tile = gridStep * vp.zoom;
  const dotRadius = Math.min(1.7, Math.max(0.9, vp.zoom * 1.1));

  const cursor = panning
    ? 'grabbing'
    : spaceDown || tool === 'hand'
      ? 'grab'
      : tool === 'laser'
        ? LASER_CURSOR
        : tool === 'select'
          ? hoverCursor
          : tool === 'eraser' && eraserCursor
            ? 'none'
            : tool === 'text'
              ? 'text'
              : 'crosshair';

  const statusMeta =
    status === 'synced'
      ? { label: 'Synced', Icon: Cloud, tone: 'bg-success-soft text-success' }
      : status === 'connecting'
        ? { label: 'Connecting', Icon: Loader2, tone: 'bg-warn-soft text-warn' }
        : { label: 'Offline', Icon: CloudOff, tone: 'bg-subtle text-muted' };

  const visibleUsers = onlineUsers.slice(0, 4);
  const overflowUsers = Math.max(0, onlineUsers.length - visibleUsers.length);
  const highlightId = hoverId ?? layerHoverId;
  const hist = historyRef.current;
  void histVersion;
  const effectiveDark = dark || settings.boardMode === 'chalkboard';
  const dotColor =
    settings.boardMode === 'chalkboard'
      ? 'rgba(255, 255, 255, 0.22)'
      : settings.boardMode === 'sketch'
        ? dark
          ? 'rgba(255, 248, 232, 0.14)'
          : 'rgba(130, 110, 82, 0.22)'
        : 'rgb(var(--dot))';
  const surfaceBgColor =
    settings.boardMode === 'chalkboard'
      ? '#35684e'
      : settings.boardMode === 'sketch'
        ? dark
          ? '#231f1a'
          : '#fbf8f1'
        : undefined;

  /* ------------------------------------------------------------------------------------------ */
  /* Render                                                                                       */
  /* ------------------------------------------------------------------------------------------ */
  return (
    <RenderEnvContext.Provider
      value={{
        docId,
        dark,
        boardMode: settings.boardMode,
        monochrome: settings.monochrome,
      }}
    >
      <div className="absolute inset-0 overflow-hidden" data-testid="canvas-workspace">
        <CanvasContextMenu
          canEdit={canEdit}
          hasSelection={selected.length > 0}
          allLocked={selected.length > 0 && selected.every((s) => s.locked)}
          onCopy={() => copySelection()}
          onCut={() => {
            if (copySelection()) deleteSelection(true);
          }}
          onPaste={() => void pasteFromMenu()}
          onDuplicate={duplicateSelection}
          onGroup={() => setGroup(true)}
          onUngroup={() => setGroup(false)}
          onFlip={flip}
          onCopyStyle={copyStyle}
          onPasteStyle={() => {
            if (copiedStyleRef.current) applyPatch(copiedStyleRef.current);
          }}
          onReorder={reorder}
          onToggleLock={() => toggleLock()}
          onDelete={() => deleteSelection()}
          onSelectAll={selectAll}
          onFit={fitAll}
        >
          <div
            ref={containerRef}
            tabIndex={0}
            role="application"
            aria-label="Canvas. Use the toolbar to draw; press question mark for keyboard shortcuts."
            data-testid="canvas-surface"
            className="canvas-surface absolute inset-0 outline-none"
            style={{
              cursor,
              backgroundColor: surfaceBgColor,
              backgroundImage: settings.grid
                ? `radial-gradient(circle at center, ${dotColor} ${dotRadius}px, transparent ${dotRadius + 0.7}px)`
                : undefined,
              backgroundSize: settings.grid ? `${tile}px ${tile}px` : undefined,
              backgroundPosition: settings.grid
                ? `${vp.x - tile / 2}px ${vp.y - tile / 2}px`
                : undefined,
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onPointerLeave={() => {
              client.setPointer(null);
              setHoverId(null);
              setBindHint([]);
              setEraserCursor(null);
            }}
            onDoubleClick={onDoubleClick}
            onContextMenu={(e) => {
              const hit = hitTest(screenToWorld(vpRef.current, localPoint(e)));
              if (hit && !selRef.current.includes(hit.id)) select([hit.id]);
              else if (!hit && selRef.current.length > 0) select([]);
            }}
            onDragOver={onDragOver}
            onDragLeave={() => setDropActive(false)}
            onDrop={onDrop}
          >
            <svg
              ref={svgRef}
              className="absolute inset-0 h-full w-full overflow-visible"
              style={settings.monochrome ? { filter: 'grayscale(100%) contrast(1.1)' } : undefined}
              aria-hidden
            >
              <StageDefs />
              <g transform={`translate(${vp.x} ${vp.y}) scale(${vp.zoom})`}>
                {shapes.map((s) => (
                  <ShapeView
                    key={s.id}
                    shape={s}
                    hideText={s.id === editingId}
                    faded={erasing.has(s.id)}
                  />
                ))}
                {draft ? <ShapeView shape={draft} /> : null}
              </g>
            </svg>
            <EmbedLayer shapes={shapes} vp={vp} activeId={activeEmbed} />
            <Overlay
              vp={vp}
              frame={
                (tool === 'select' || tool === 'lasso') && editing?.kind !== 'text' ? frame : null
              }
              lasso={lasso}
              bindHint={bindHint}
              shapes={shapes}
              hoverId={tool === 'select' ? highlightId : null}
              selectedIds={selectedIds}
              others={others}
              marquee={marquee}
              editingId={editingId}
              guides={guides}
              eraserTrailPath={eraserTrailPath}
              laserRef={laserRef}
              eraserCursor={tool === 'eraser' && !panning && !spaceDown ? eraserCursor : null}
            />
            {dropActive ? (
              <div className="pointer-events-none absolute inset-3 rounded-3xl border-2 border-dashed border-brand/60 bg-brand/5" />
            ) : null}
          </div>
        </CanvasContextMenu>

        {editingShape ? (
          <TextEditor
            key={editingShape.id}
            shape={editingShape}
            vp={vp}
            dark={settings.monochrome ? dark && settings.boardMode !== 'chalkboard' : effectiveDark}
            monochrome={settings.monochrome}
            value={editValue}
            onChange={(v) => {
              editValueRef.current = v;
              setEditValue(v);
            }}
            onCommit={commitEdit}
          />
        ) : null}

        {revokedReason ? (
          <div
            role="alert"
            data-testid="revoked-banner"
            className="pointer-events-auto absolute inset-x-0 top-3 z-40 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] animate-slide-up items-center gap-2 rounded-2xl bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger shadow-float"
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            {revokedReason} The canvas is now read-only.
          </div>
        ) : (
          <FloatingToolbar
            tool={tool}
            onToolChange={handleToolChange}
            canEdit={canEdit}
            toolLocked={toolLocked}
            onToggleLock={() => setToolLocked((v) => !v)}
            onGenerate={() => setDiagramOpen(true)}
          />
        )}

        {tool === 'bucket' && canEdit ? (
          <div
            role="toolbar"
            aria-label="Fill colour"
            className="pointer-events-auto absolute inset-x-0 top-[4.25rem] z-30 mx-auto flex w-fit max-w-[18rem] flex-wrap justify-center gap-1.5 rounded-2xl bg-surface/95 p-2 shadow-float backdrop-blur max-sm:bottom-[10rem] max-sm:top-auto"
          >
            {FILL_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c === 'transparent' ? 'No fill' : `Fill ${c}`}
                aria-pressed={bucketColor === c}
                onClick={() => setBucketColor(c)}
                className={cn(
                  'h-6 w-6 rounded-md border border-line',
                  bucketColor === c && 'ring-2 ring-brand ring-offset-1',
                )}
                style={{
                  background:
                    c === 'transparent'
                      ? 'linear-gradient(135deg, transparent 45%, #dc2626 45% 55%, transparent 55%)'
                      : c,
                }}
              />
            ))}
          </div>
        ) : null}

        <LeftRail
          tab={leftTab}
          onTab={setLeftTab}
          canEdit={canEdit}
          onUploadImage={openFilePicker}
        />
        {leftTab ? (
          <LibraryPanel
            key={leftTab}
            tab={leftTab}
            onClose={() => setLeftTab(null)}
            canEdit={canEdit}
            shapes={shapes}
            selectedIds={selectedIds}
            onInsertAsset={(id) => insertAsset(id)}
            onInsertTemplate={(id) => insertTemplate(id)}
            onUploadImage={openFilePicker}
            onSelectLayer={selectLayer}
            onRenameLayer={renameLayer}
            onToggleLockLayer={(id) => toggleLock([id])}
            onMoveLayer={(id, index) =>
              mutate('Reorder layer', () => client.moveToIndex(id, index))
            }
            onHoverLayer={setLayerHoverId}
          />
        ) : null}

        {propsVisible ? (
          <PropertiesPanel
            shapes={selected}
            style={style}
            canEdit={canEdit}
            settings={settings}
            onSettings={updateSettings}
            onChange={applyPatch}
            onAlign={align}
            onDistribute={distribute}
            onReorder={reorder}
            onDuplicate={duplicateSelection}
            onDelete={() => deleteSelection()}
            onToggleLock={() => toggleLock()}
            onRandomizeColors={randomizeSelectionColors}
            onExport={handleExport}
            onShortcuts={() => setShortcutsOpen(true)}
            onClose={() => setPanelMode('closed')}
          />
        ) : null}

        <ZoomControls
          zoom={vp.zoom}
          canUndo={hist.canUndo}
          canRedo={hist.canRedo}
          canEdit={canEdit}
          hasSelection={selected.length > 0}
          onUndo={() => runHistory('undo')}
          onRedo={() => runHistory('redo')}
          onZoomIn={() => zoomBy(1.25)}
          onZoomOut={() => zoomBy(0.8)}
          onReset={zoomTo100}
          onFit={fitAll}
          onFitSelection={fitSelection}
        />

        <div className="pointer-events-auto absolute bottom-3 right-3 z-30 flex items-center gap-0.5 rounded-2xl bg-surface/95 p-1 shadow-float backdrop-blur max-sm:bottom-auto max-sm:top-3 max-sm:max-w-[calc(100%-5rem)] max-sm:flex-wrap max-sm:justify-end">
          <Menu>
            <MenuTrigger asChild>
              <IconButton
                label="Board style"
                shortcut="⇧B"
                tooltipSide="top"
                active={settings.boardMode !== 'clean'}
              >
                <PenLine className="h-4 w-4" />
              </IconButton>
            </MenuTrigger>
            <MenuContent align="end" side="top">
              {(
                [
                  ['clean', 'Clean board'],
                  ['sketch', 'Sketchbook mode'],
                  ['chalkboard', 'Chalkboard mode'],
                ] as readonly [BoardMode, string][]
              ).map(([mode, label]) => (
                <MenuItem
                  key={mode}
                  onSelect={() => updateSettings({ boardMode: mode })}
                  className="justify-between gap-4"
                >
                  <span>{label}</span>
                  {settings.boardMode === mode ? (
                    <Check className="h-3.5 w-3.5 text-brand" />
                  ) : null}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
          <IconButton
            label="Black & white mode"
            shortcut="M"
            tooltipSide="top"
            active={settings.monochrome}
            onClick={() => updateSettings({ monochrome: !settings.monochrome })}
          >
            <Contrast className="h-4 w-4" />
          </IconButton>
          <IconButton
            label="Random colors"
            shortcut="C"
            tooltipSide="top"
            active={settings.randomColors}
            onClick={() => updateSettings({ randomColors: !settings.randomColors })}
          >
            <Palette className="h-4 w-4" />
          </IconButton>
          <IconButton
            label="Snap to grid"
            tooltipSide="top"
            active={settings.snap}
            onClick={() => updateSettings({ snap: !settings.snap })}
          >
            <Magnet className="h-4 w-4" />
          </IconButton>
          <Menu>
            <MenuTrigger asChild>
              <IconButton label="Export canvas" tooltipSide="top">
                <Download className="h-4 w-4" />
              </IconButton>
            </MenuTrigger>
            <MenuContent align="end" side="top">
              <MenuItem onSelect={() => void handleExport('svg')}>Export as SVG</MenuItem>
              <MenuItem onSelect={() => void handleExport('png')}>Export as PNG</MenuItem>
              <MenuItem onSelect={() => void handleExport('copy-png')}>Copy as PNG</MenuItem>
              <MenuItem onSelect={() => void handleExport('json')}>Export as JSON</MenuItem>
            </MenuContent>
          </Menu>
          <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />
          <IconButton
            label={propsVisible ? 'Hide properties' : 'Show properties'}
            tooltipSide="top"
            active={propsVisible}
            onClick={() => setPanelMode(propsVisible ? 'closed' : 'open')}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </IconButton>
          <IconButton
            label="Keyboard shortcuts"
            className="max-sm:hidden"
            shortcut="?"
            tooltipSide="top"
            onClick={() => setShortcutsOpen(true)}
          >
            <Keyboard className="h-4 w-4" />
          </IconButton>
        </div>

        {uploading > 0 ? (
          <div
            role="status"
            className="pointer-events-none absolute inset-x-0 bottom-16 max-sm:bottom-[10rem] z-40 mx-auto flex w-fit animate-slide-up items-center gap-2 rounded-full bg-surface px-3.5 py-2 text-xs font-medium shadow-float"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
            Uploading image…
          </div>
        ) : null}

        {shapes.length === 0 && canEdit && !editingId && !draft && tool === 'select' && !leftTab ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
            <div className="pointer-events-auto max-w-sm animate-slide-up rounded-3xl bg-surface/95 p-6 text-center shadow-float backdrop-blur">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
                <Sparkles className="h-6 w-6" />
              </span>
              <h2 className="text-base font-semibold">Your canvas is empty</h2>
              <p className="mt-1 text-sm text-muted">
                Pick a tool above, drag elements in from the library, or start from a template.
                Double-click anywhere to add text.
              </p>
              <div className="mt-5 flex justify-center gap-2">
                <Button
                  variant="primary"
                  icon={<LayoutTemplate className="h-4 w-4" />}
                  onClick={() => setLeftTab('templates')}
                >
                  Browse templates
                </Button>
                <Button
                  icon={<Shapes className="h-4 w-4" />}
                  onClick={() => setLeftTab('elements')}
                >
                  Browse elements
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        <p className="sr-only" aria-live="polite">
          {selected.length === 0
            ? ''
            : `${selected.length} ${selected.length === 1 ? 'item' : 'items'} selected`}
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept={IMAGE_MIMES.join(',')}
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-label="Upload image"
          onChange={(e) => {
            [...(e.target.files ?? [])].slice(0, 6).forEach((f, i) => {
              const c = viewportCenterWorld();
              void uploadImage(f, { x: c.x + i * 28, y: c.y + i * 28 });
            });
            e.target.value = '';
          }}
        />
      </div>

      <TopBarActionsPortal>
        <div className="flex items-center gap-2.5">
          <span
            data-testid="sync-status"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
              statusMeta.tone,
            )}
          >
            <statusMeta.Icon
              className={cn('h-3.5 w-3.5', status === 'connecting' && 'animate-spin')}
              aria-hidden
            />
            <span className="max-2xl:sr-only">{statusMeta.label}</span>
          </span>
          {!canEdit && revokedReason === null ? (
            <span className="hidden rounded-full bg-warn-soft px-2.5 py-1 text-xs font-semibold text-warn sm:inline">
              View only
            </span>
          ) : null}
          <div data-testid="online-users" className="flex items-center -space-x-1.5">
            {visibleUsers.map((u) => (
              <Avatar
                key={u.clientId}
                name={u.name}
                label={u.clientId === client.awareness.clientID ? `${u.name} (you)` : u.name}
                color={u.color}
                size="sm"
              />
            ))}
            {overflowUsers > 0 ? (
              <span className="z-10 inline-flex h-6 w-6 items-center justify-center rounded-full bg-subtle text-xs font-semibold text-muted ring-2 ring-surface">
                +{overflowUsers}
              </span>
            ) : null}
          </div>
          {canEdit ? (
            <IconButton label="Draw with AI" size="sm" onClick={() => setDiagramOpen(true)}>
              <Sparkles className="h-4 w-4" />
            </IconButton>
          ) : null}
          {revokedReason === null ? (
            <IconButton
              label="Version history"
              size="sm"
              active={historyOpen}
              onClick={() => setHistoryOpen((value) => !value)}
            >
              <History className="h-4 w-4" />
            </IconButton>
          ) : null}
          {effectiveRole === 'owner' && revokedReason === null ? (
            <Button
              size="sm"
              variant="primary"
              icon={<Share2 className="h-3.5 w-3.5" />}
              onClick={() => setShareOpen(true)}
            >
              <span className="max-sm:sr-only">Share</span>
            </Button>
          ) : null}
        </div>
      </TopBarActionsPortal>

      <EmbedDialog open={embedOpen} onOpenChange={setEmbedOpen} onInsert={insertEmbed} />
      <DiagramDialog
        docId={docId}
        open={diagramOpen}
        onOpenChange={setDiagramOpen}
        onDiagram={(data) => insertSpecs('AI diagram', buildDiagram(data))}
      />
      <HistoryDrawer
        docId={docId}
        canEdit={canEdit}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
      />
      <ShareDialog docId={docId} open={shareOpen} onOpenChange={setShareOpen} />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </RenderEnvContext.Provider>
  );
}
