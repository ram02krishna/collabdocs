import { jwtVerify } from 'jose';
import { AppError, WS_CLOSE_CODE, roleSchema, type Role } from '@collabdocs/shared';
import type { TicketStore } from './ticketStore.js';

export interface VerifiedWsTicket {
  userId: string;
  docId: string;
  role: Role;
  jti: string;
}

export async function verifyGatewayTicket(params: {
  token: string;
  expectedDocId: string;
  secret: string;
  ticketStore: TicketStore;
}): Promise<VerifiedWsTicket> {
  const { token, expectedDocId, secret, ticketStore } = params;
  const key = new TextEncoder().encode(secret);

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, key, { algorithms: ['HS256'] });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new AppError('Invalid or expired WebSocket ticket', {
      statusCode: 401,
      wsCloseCode: WS_CLOSE_CODE.UNAUTHENTICATED,
      code: 'INVALID_TICKET',
    });
  }

  const parsedRole = roleSchema.safeParse(payload.role);
  if (
    typeof payload.userId !== 'string' ||
    typeof payload.docId !== 'string' ||
    typeof payload.jti !== 'string' ||
    !parsedRole.success
  ) {
    throw new AppError('Malformed WebSocket ticket claims', {
      statusCode: 401,
      wsCloseCode: WS_CLOSE_CODE.UNAUTHENTICATED,
      code: 'MALFORMED_TICKET',
    });
  }

  if (payload.docId !== expectedDocId) {
    throw new AppError('Ticket docId does not match requested document', {
      statusCode: 403,
      wsCloseCode: WS_CLOSE_CODE.FORBIDDEN,
      code: 'DOC_MISMATCH',
    });
  }

  const firstUse = await ticketStore.consumeOnce(payload.jti, 60);
  if (!firstUse) {
    throw new AppError('WebSocket ticket has already been used', {
      statusCode: 401,
      wsCloseCode: WS_CLOSE_CODE.UNAUTHENTICATED,
      code: 'TICKET_REUSED',
    });
  }

  return {
    userId: payload.userId,
    docId: payload.docId,
    role: parsedRole.data,
    jti: payload.jti,
  };
}
