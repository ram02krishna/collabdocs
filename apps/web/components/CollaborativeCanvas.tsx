'use client';

import { ArrowDown, ArrowUp, Circle, Share2, Square, StickyNote, Trash2, Type } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasShape } from '@collabdocs/crdt';
import { WS_CLOSE_CODE, canEditRole, type Role } from '@collabdocs/shared';
import { CanvasCollabClient, type CanvasPresenceUser } from '@/lib/collab/canvasClient';
import type { CollabStatus } from '@/lib/collab/provider';
import { ShareDialog } from './ShareDialog';
import { useToast } from './ToastProvider';

const SWATCHES = ['#dbeafe', '#dcfce7', '#fef08a', '#fce7f3', '#ede9fe', '#f1f5f9'] as const;

interface CollaborativeCanvasProps {
  docId: string;
  title: string;
  role: Role;
  user: { id: string; name: string };
}

export function CollaborativeCanvas({ docId, title, role, user }: CollaborativeCanvasProps) {
  const { notify } = useToast();
  const [effectiveRole, setEffectiveRole] = useState<Role>(role);
  const canEdit = canEditRole(effectiveRole);

  useEffect(() => {
    setEffectiveRole(role);
  }, [role]);

  const client = useMemo(
    () => new CanvasCollabClient(docId, { id: user.id, name: user.name }),
    [docId, user.id, user.name],
  );

  const [shapes, setShapes] = useState<CanvasShape[]>(() => client.getShapes());
  const [status, setStatus] = useState<CollabStatus>('offline');
  const [onlineUsers, setOnlineUsers] = useState<CanvasPresenceUser[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [revokedReason, setRevokedReason] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    shapeId: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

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
      client.destroy();
    };
  }, [client, notify, user.id]);

  const selectedShape = shapes.find((s) => s.id === selectedId) ?? null;

  function toSvgCoords(clientX: number, clientY: number): { x: number; y: number } {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.round(clientX - rect.left),
      y: Math.round(clientY - rect.top),
    };
  }

  return (
    <div className="flex h-full min-h-[calc(100vh-3.5rem)] flex-col bg-slate-50 dark:bg-slate-950">
      {/* Canvas Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-6 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-slate-900 dark:text-slate-100">{title}</span>
          <span
            data-testid="sync-status"
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
              status === 'synced'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : status === 'connecting'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                status === 'synced'
                  ? 'bg-emerald-500'
                  : status === 'connecting'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
              }`}
            />
            {status === 'synced' ? 'Synced' : status === 'connecting' ? 'Connecting' : 'Offline'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div data-testid="online-users" className="flex items-center gap-1.5">
            {onlineUsers.map((u) => (
              <span
                key={u.clientId}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: u.color }} />
                <span>{u.name}</span>
              </span>
            ))}
          </div>

          {!canEdit && (
            <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              Read-only ({effectiveRole})
            </span>
          )}

          {effectiveRole === 'owner' && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share
            </button>
          )}
        </div>
      </div>

      {revokedReason && (
        <div
          role="alert"
          data-testid="revoked-banner"
          className="border-b border-red-200 bg-red-50 px-6 py-2 text-xs font-medium text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
        >
          {revokedReason}
        </div>
      )}

      {/* Shape Creation & Z-Order Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-6 py-2 dark:border-slate-800 dark:bg-slate-900/70">
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setSelectedId(client.addShape('rect').id)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <Square className="h-3.5 w-3.5" />
          Rectangle
        </button>
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setSelectedId(client.addShape('ellipse').id)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <Circle className="h-3.5 w-3.5" />
          Ellipse
        </button>
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setSelectedId(client.addShape('sticky').id)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <StickyNote className="h-3.5 w-3.5" />
          Sticky
        </button>
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setSelectedId(client.addShape('text').id)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <Type className="h-3.5 w-3.5" />
          Text
        </button>

        {selectedShape && canEdit && (
          <>
            <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />
            <div className="flex items-center gap-1">
              {SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Fill ${swatch}`}
                  onClick={() => client.updateShape(selectedShape.id, { fill: swatch })}
                  className={`h-5 w-5 rounded border ${
                    selectedShape.fill === swatch
                      ? 'border-slate-900 ring-1 ring-slate-900'
                      : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => client.bringForward(selectedShape.id)}
              title="Bring Forward"
              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              Forward
            </button>
            <button
              type="button"
              onClick={() => client.sendBackward(selectedShape.id)}
              title="Send Backward"
              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              Backward
            </button>
            <button
              type="button"
              onClick={() => {
                client.deleteShape(selectedShape.id);
                setSelectedId(null);
              }}
              className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </>
        )}
      </div>

      {/* Interactive SVG Canvas */}
      <div className="relative flex-1 overflow-auto p-6">
        <svg
          ref={svgRef}
          width={1400}
          height={820}
          className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
          style={{
            backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
          onPointerDown={(e) => {
            if (e.target === svgRef.current) {
              setSelectedId(null);
              setEditingTextId(null);
            }
          }}
          onPointerMove={(e) => {
            const pt = toSvgCoords(e.clientX, e.clientY);
            client.setPointer(pt);

            const drag = dragRef.current;
            if (!drag || !canEdit) return;
            const dx = pt.x - drag.startX;
            const dy = pt.y - drag.startY;
            if (drag.mode === 'move') {
              client.updateShape(drag.shapeId, {
                x: Math.max(0, drag.origX + dx),
                y: Math.max(0, drag.origY + dy),
              });
            } else {
              client.updateShape(drag.shapeId, {
                width: Math.max(60, drag.origW + dx),
                height: Math.max(40, drag.origH + dy),
              });
            }
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onPointerLeave={() => {
            dragRef.current = null;
            client.setPointer(null);
          }}
        >
          {shapes.map((shape) => {
            const isSelected = shape.id === selectedId;
            return (
              <g
                key={shape.id}
                transform={`translate(${shape.x}, ${shape.y})`}
                className={canEdit ? 'cursor-move' : 'cursor-default'}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setSelectedId(shape.id);
                  if (!canEdit) return;
                  const pt = toSvgCoords(e.clientX, e.clientY);
                  dragRef.current = {
                    shapeId: shape.id,
                    mode: 'move',
                    startX: pt.x,
                    startY: pt.y,
                    origX: shape.x,
                    origY: shape.y,
                    origW: shape.width,
                    origH: shape.height,
                  };
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!canEdit) return;
                  setEditingTextId(shape.id);
                  setEditingValue(shape.text);
                }}
              >
                {shape.kind === 'ellipse' ? (
                  <ellipse
                    cx={shape.width / 2}
                    cy={shape.height / 2}
                    rx={shape.width / 2}
                    ry={shape.height / 2}
                    fill={shape.fill}
                    stroke={isSelected ? '#2563eb' : '#94a3b8'}
                    strokeWidth={isSelected ? 2 : 1.25}
                  />
                ) : (
                  <rect
                    width={shape.width}
                    height={shape.height}
                    rx={shape.kind === 'sticky' ? 4 : 8}
                    fill={shape.fill}
                    stroke={
                      shape.kind === 'text' && !isSelected
                        ? 'transparent'
                        : isSelected
                          ? '#2563eb'
                          : '#94a3b8'
                    }
                    strokeWidth={isSelected ? 2 : 1.25}
                  />
                )}

                <foreignObject x={8} y={8} width={shape.width - 16} height={shape.height - 16}>
                  {editingTextId === shape.id ? (
                    <textarea
                      autoFocus
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onBlur={() => {
                        client.updateShape(shape.id, { text: editingValue });
                        setEditingTextId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          client.updateShape(shape.id, { text: editingValue });
                          setEditingTextId(null);
                        }
                      }}
                      className="h-full w-full resize-none bg-transparent text-center text-sm text-slate-900 focus:outline-none"
                    />
                  ) : (
                    <div className="flex h-full w-full select-none items-center justify-center break-words text-center text-sm text-slate-900">
                      {shape.text}
                    </div>
                  )}
                </foreignObject>

                {isSelected && canEdit && (
                  <rect
                    x={shape.width - 10}
                    y={shape.height - 10}
                    width={10}
                    height={10}
                    rx={2}
                    fill="#2563eb"
                    className="cursor-nwse-resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const pt = toSvgCoords(e.clientX, e.clientY);
                      dragRef.current = {
                        shapeId: shape.id,
                        mode: 'resize',
                        startX: pt.x,
                        startY: pt.y,
                        origX: shape.x,
                        origY: shape.y,
                        origW: shape.width,
                        origH: shape.height,
                      };
                    }}
                  />
                )}
              </g>
            );
          })}

          {/* Live remote collaborator pointers */}
          {onlineUsers
            .filter((u) => u.clientId !== client.awareness.clientID && u.cursor)
            .map((u) => (
              <g
                key={u.clientId}
                transform={`translate(${u.cursor!.x}, ${u.cursor!.y})`}
                pointerEvents="none"
              >
                <circle r={4} fill={u.color} />
                <text x={8} y={4} fontSize={11} fontWeight={600} fill={u.color}>
                  {u.name}
                </text>
              </g>
            ))}
        </svg>
      </div>

      <ShareDialog docId={docId} open={shareOpen} onOpenChange={setShareOpen} />
    </div>
  );
}
