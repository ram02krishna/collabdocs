import { z } from 'zod';
import { DOC_TYPES, ROLES, VERSION_KINDS } from './constants.js';

export const uuidSchema = z.string().uuid();
export const roleSchema = z.enum(ROLES);
export const docTypeSchema = z.enum(DOC_TYPES);
export const versionKindSchema = z.enum(VERSION_KINDS);

export const wsControlEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('role_changed'),
    docId: uuidSchema,
    userId: uuidSchema,
    role: roleSchema,
  }),
  z.object({
    type: z.literal('access_revoked'),
    docId: uuidSchema,
    userId: uuidSchema,
  }),
  z.object({
    type: z.literal('doc_deleted'),
    docId: uuidSchema,
  }),
  z.object({
    type: z.literal('doc_restored'),
    docId: uuidSchema,
    versionId: uuidSchema.optional(),
  }),
  z.object({
    type: z.literal('comment_updated'),
    docId: uuidSchema,
  }),
]);

export type WsControlEvent = z.infer<typeof wsControlEventSchema>;

export const canvasLamportTsSchema = z.object({
  lamport: z.number().int().nonnegative(),
  clientId: z.string().min(1).max(128),
});

/**
 * Every canvas field that may travel over the wire. `@collabdocs/crdt` owns the matching
 * `CANVAS_FIELDS` list; a unit test in apps/gateway asserts the two never drift apart.
 */
export const CANVAS_OP_FIELDS = [
  'kind',
  'x',
  'y',
  'width',
  'height',
  'fill',
  'text',
  'zIndex',
  'deleted',
  'stroke',
  'strokeWidth',
  'strokeStyle',
  'opacity',
  'rotation',
  'radius',
  'fontSize',
  'fontFamily',
  'textAlign',
  'color',
  'points',
  'src',
  'locked',
  'name',
  'startBinding',
  'endBinding',
  'startHead',
  'endHead',
  'groupId',
] as const;

export const canvasOpSchema = z.object({
  shapeId: z.string().min(1).max(128),
  field: z.enum(CANVAS_OP_FIELDS),
  value: z.unknown(),
  ts: canvasLamportTsSchema,
});

export const canvasWireMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ops'),
    ops: z.array(canvasOpSchema).max(2000),
  }),
  z.object({
    type: z.literal('sync_req'),
  }),
]);

export type CanvasWireMessage = z.infer<typeof canvasWireMessageSchema>;
