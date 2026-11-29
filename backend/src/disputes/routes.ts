// Project: Via Nostra
// File: backend/src/disputes/routes.ts
// Purpose: The web addresses for disputes. The renter and the owner of a booking can
//          open a dispute, exchange messages and upload photo evidence, and the
//          opener can withdraw it. Support staff see all disputes, join the
//          conversation and resolve each one with a decision. Nobody can resolve a
//          dispute on their own booking. Everyone involved is notified.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission, requireUser } from '../auth/guards.js';
import { hasPermission } from '../auth/permissions.js';
import { readUpload } from '../cars/uploads.js';
import { idParamSchema, paginationSchema, sendError, sendValidationError } from '../http.js';
import { notify, notifyMany } from '../notifications/service.js';
import { deleteFile, fileExists, openFile, saveFile } from '../storage/files.js';
import type { User } from '../users/repository.js';
import {
  MAX_ATTACHMENTS,
  addAttachment,
  addMessage,
  countAttachments,
  createDispute,
  getAttachmentFile,
  getDisputeContext,
  listAttachments,
  listDisputes,
  listEligibleBookings,
  listMessages,
  resolveDispute,
  withdrawDispute,
} from './repository.js';
import type {
  DisputeAttachment,
  DisputeContext,
  DisputeListItem,
  DisputeMessage,
  PartyRole,
} from './repository.js';

const createSchema = z.strictObject({
  bookingId: z.uuid(),
  category: z.enum(['car_damage', 'car_condition', 'no_show_or_late', 'extra_charges', 'safety', 'other']),
  description: z.string().trim().min(20).max(2000),
});

const messageSchema = z.strictObject({ body: z.string().trim().min(1).max(2000) });

const resolveSchema = z.strictObject({
  outcome: z.enum(['in_favour_of_opener', 'in_favour_of_other_party', 'no_fault']),
  resolution: z.string().trim().min(10).max(2000),
});

const attachmentParams = z.object({ id: z.uuid(), attachmentId: z.uuid() });
const statusEnum = z.enum(['open', 'resolved', 'withdrawn']);
const mineSchema = paginationSchema.extend({ status: statusEnum.optional() });
const adminListSchema = paginationSchema.extend({ status: statusEnum.default('open') });

function roleOf(context: DisputeContext, account: User): PartyRole | null {
  if (account.id === context.renterId) {
    return 'renter';
  }
  if (account.id === context.ownerId) {
    return 'owner';
  }
  return hasPermission(account.roles, 'support.handle') ? 'staff' : null;
}

type Loaded = { context: DisputeContext; role: PartyRole; account: User };

// Loads a dispute for the logged-in person, or sends "not found" when it is not theirs.
async function load(
  request: FastifyRequest,
  reply: FastifyReply,
  id: string,
): Promise<Loaded | FastifyReply> {
  const account = currentAccount(request);
  const context = await getDisputeContext(id);
  const role = context ? roleOf(context, account) : null;
  if (!context || !role) {
    return sendError(reply, 404, 'Not Found', 'Dispute not found');
  }
  return { context, role, account };
}

function everyoneElse(context: DisputeContext, role: PartyRole): string[] {
  if (role === 'renter') {
    return [context.ownerId];
  }
  if (role === 'owner') {
    return [context.renterId];
  }
  return [context.renterId, context.ownerId];
}

function carName(context: DisputeContext): string {
  return `${context.carMake} ${context.carModel}`;
}

function toDetail(
  context: DisputeContext,
  role: PartyRole,
  account: User,
  messages: DisputeMessage[],
  attachments: DisputeAttachment[],
) {
  return {
    dispute: {
      id: context.id,
      bookingId: context.bookingId,
      category: context.category,
      description: context.description,
      status: context.status,
      outcome: context.outcome,
      resolution: context.resolution,
      resolvedAt: context.resolvedAt,
      createdAt: context.createdAt,
      openedByRole: context.openedBy === context.renterId ? 'renter' : 'owner',
      openedByMe: context.openedBy === account.id,
    },
    viewerRole: role,
    booking: {
      id: context.bookingId,
      status: context.bookingStatus,
      startDate: context.startDate,
      endDate: context.endDate,
      carMake: context.carMake,
      carModel: context.carModel,
      plateNumber: context.plateNumber,
    },
    parties:
      role === 'staff'
        ? { renterName: context.renterName, ownerName: context.ownerName }
        : {
            otherPartyName:
              role === 'renter' ? context.ownerName : (context.renterName.split(' ')[0] ?? ''),
          },
    messages: messages.map((message) => ({
      id: message.id,
      authorRole: message.authorRole,
      body: message.body,
      createdAt: message.createdAt,
      mine: message.authorId === account.id,
    })),
    attachments: attachments.map((attachment) => ({
      id: attachment.id,
      uploaderRole: attachment.uploaderRole,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      createdAt: attachment.createdAt,
    })),
  };
}

function toUserListItem(item: DisputeListItem, userId: string) {
  const isRenter = item.renterId === userId;
  return {
    id: item.id,
    bookingId: item.bookingId,
    category: item.category,
    status: item.status,
    outcome: item.outcome,
    createdAt: item.createdAt,
    carMake: item.carMake,
    carModel: item.carModel,
    startDate: item.startDate,
    endDate: item.endDate,
    messageCount: item.messageCount,
    myRole: isRenter ? 'renter' : 'owner',
    otherPartyName: isRenter ? item.ownerName : (item.renterName.split(' ')[0] ?? ''),
  };
}

function toStaffListItem(item: DisputeListItem) {
  return {
    id: item.id,
    bookingId: item.bookingId,
    category: item.category,
    status: item.status,
    outcome: item.outcome,
    createdAt: item.createdAt,
    carMake: item.carMake,
    carModel: item.carModel,
    plateNumber: item.plateNumber,
    startDate: item.startDate,
    endDate: item.endDate,
    messageCount: item.messageCount,
    renterName: item.renterName,
    ownerName: item.ownerName,
    openedByRole: item.openedBy === item.renterId ? 'renter' : 'owner',
  };
}

export async function disputeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/disputes/eligible', { preHandler: requireUser }, async (request) => ({
    items: await listEligibleBookings(currentAccount(request).id),
  }));

  app.get('/disputes/mine', { preHandler: requireUser }, async (request, reply) => {
    const query = mineSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const account = currentAccount(request);
    const { items, total } = await listDisputes({ userId: account.id, ...query.data });
    return {
      items: items.map((item) => toUserListItem(item, account.id)),
      total,
      limit: query.data.limit,
      offset: query.data.offset,
    };
  });

  app.post(
    '/disputes',
    { preHandler: requireUser, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = createSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const account = currentAccount(request);
      const outcome = await createDispute({ openedBy: account.id, ...body.data });
      if (!outcome.ok) {
        switch (outcome.reason) {
          case 'not_found':
            return sendError(reply, 404, 'Not Found', 'Booking not found');
          case 'not_eligible':
            return sendError(
              reply,
              409,
              'Conflict',
              'A dispute can be opened while a rental is under way, or within 14 days after the return',
            );
          case 'duplicate':
            return sendError(reply, 409, 'Conflict', 'There is already an open dispute on this booking');
        }
      }

      const dispute = outcome.dispute;
      const role: PartyRole = account.id === dispute.renterId ? 'renter' : 'owner';
      await notify({
        userId: everyoneElse(dispute, role)[0] ?? dispute.ownerId,
        kind: 'dispute',
        title: 'A dispute was opened on your booking',
        body: `${carName(dispute)}: open the dispute to read it and reply.`,
        link: `/disputes/${dispute.id}`,
      });
      await recordAudit({
        actorId: account.id,
        action: 'dispute.opened',
        entityType: 'dispute',
        entityId: dispute.id,
        metadata: { bookingId: dispute.bookingId, category: dispute.category },
        ip: request.ip,
      });
      return reply.code(201).send({ dispute: { id: dispute.id } });
    },
  );

  app.get('/disputes/:id', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const loaded = await load(request, reply, params.data.id);
    if (!('context' in loaded)) {
      return loaded;
    }
    const [messages, attachments] = await Promise.all([
      listMessages(loaded.context.id),
      listAttachments(loaded.context.id),
    ]);
    return toDetail(loaded.context, loaded.role, loaded.account, messages, attachments);
  });

  app.post(
    '/disputes/:id/messages',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = messageSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const loaded = await load(request, reply, params.data.id);
      if (!('context' in loaded)) {
        return loaded;
      }
      const { context, role, account } = loaded;
      if (context.status !== 'open') {
        return sendError(reply, 409, 'Conflict', 'This dispute is closed');
      }

      const message = await addMessage({
        disputeId: context.id,
        authorId: account.id,
        authorRole: role,
        body: body.data.body,
      });
      await notifyMany(
        everyoneElse(context, role).map((userId) => ({
          userId,
          kind: 'dispute',
          title: role === 'staff' ? 'Via Nostra support replied to a dispute' : 'New message in a dispute',
          body: `${carName(context)}: ${body.data.body}`,
          link: `/disputes/${context.id}`,
        })),
      );
      return reply.code(201).send({ message: { id: message.id } });
    },
  );

  app.post(
    '/disputes/:id/attachments',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const loaded = await load(request, reply, params.data.id);
      if (!('context' in loaded)) {
        return loaded;
      }
      const { context, role, account } = loaded;
      if (context.status !== 'open') {
        return sendError(reply, 409, 'Conflict', 'This dispute is closed');
      }
      if ((await countAttachments(context.id)) >= MAX_ATTACHMENTS) {
        return sendError(reply, 409, 'Conflict', `A dispute can have at most ${MAX_ATTACHMENTS} photos`);
      }

      const upload = await readUpload(request, reply, { allowPdf: false });
      if (!('buffer' in upload)) {
        return upload;
      }
      const storageKey = await saveFile('dispute-evidence', upload.buffer);
      try {
        const attachment = await addAttachment({
          disputeId: context.id,
          uploadedBy: account.id,
          uploaderRole: role,
          storageKey,
          mimeType: upload.mime,
          sizeBytes: upload.buffer.length,
        });
        return reply.code(201).send({ attachment: { id: attachment.id } });
      } catch (error) {
        await deleteFile(storageKey).catch(() => undefined);
        throw error;
      }
    },
  );

  app.get('/disputes/:id/attachments/:attachmentId', { preHandler: requireUser }, async (request, reply) => {
    const params = attachmentParams.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const loaded = await load(request, reply, params.data.id);
    if (!('context' in loaded)) {
      return loaded;
    }
    const file = await getAttachmentFile(params.data.id, params.data.attachmentId);
    if (!file || !(await fileExists(file.storageKey))) {
      return sendError(reply, 404, 'Not Found', 'Photo not found');
    }
    return reply
      .header('Content-Type', file.mimeType)
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(openFile(file.storageKey));
  });

  app.post('/disputes/:id/withdraw', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const loaded = await load(request, reply, params.data.id);
    if (!('context' in loaded)) {
      return loaded;
    }
    const { context, role, account } = loaded;
    if (context.openedBy !== account.id) {
      return sendError(reply, 403, 'Forbidden', 'Only the person who opened the dispute can withdraw it');
    }
    if (!(await withdrawDispute(context.id))) {
      return sendError(reply, 409, 'Conflict', 'This dispute is already closed');
    }
    await notifyMany(
      everyoneElse(context, role).map((userId) => ({
        userId,
        kind: 'dispute',
        title: 'A dispute was withdrawn',
        body: `${carName(context)}: the dispute was withdrawn.`,
        link: `/disputes/${context.id}`,
      })),
    );
    await recordAudit({
      actorId: account.id,
      action: 'dispute.withdrawn',
      entityType: 'dispute',
      entityId: context.id,
      ip: request.ip,
    });
    return { ok: true };
  });

  // ----- For support staff -----

  app.get('/admin/disputes', { preHandler: requirePermission('support.handle') }, async (request, reply) => {
    const query = adminListSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { items, total } = await listDisputes(query.data);
    return {
      items: items.map(toStaffListItem),
      total,
      limit: query.data.limit,
      offset: query.data.offset,
    };
  });

  app.post(
    '/admin/disputes/:id/resolve',
    { preHandler: requirePermission('support.handle') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = resolveSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const loaded = await load(request, reply, params.data.id);
      if (!('context' in loaded)) {
        return loaded;
      }
      const { context, role, account } = loaded;
      if (role !== 'staff') {
        return sendError(reply, 403, 'Forbidden', 'You cannot resolve a dispute you are part of');
      }
      const resolved = await resolveDispute({
        id: context.id,
        resolverId: account.id,
        outcome: body.data.outcome,
        resolution: body.data.resolution,
      });
      if (!resolved) {
        return sendError(reply, 409, 'Conflict', 'This dispute is already closed');
      }
      await notifyMany(
        [context.renterId, context.ownerId].map((userId) => ({
          userId,
          kind: 'dispute',
          title: 'Your dispute was resolved',
          body: `${carName(context)}: ${body.data.resolution}`,
          link: `/disputes/${context.id}`,
        })),
      );
      await recordAudit({
        actorId: account.id,
        action: 'dispute.resolved',
        entityType: 'dispute',
        entityId: context.id,
        metadata: { outcome: body.data.outcome, resolution: body.data.resolution },
        ip: request.ip,
      });
      return { ok: true };
    },
  );
}

// File: backend/src/disputes/routes.ts
// END OF FILE