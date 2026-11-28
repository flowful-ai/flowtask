import { domainEvents } from '../events/bus.js';
import { eq, and, desc } from 'drizzle-orm';
import type { Database } from '../../db/index.js';
import { workspaceInvitations, workspaceMembers, workspaces, users } from '../../db/index.js';
import type { Result } from '@flowtask/shared';
import { ok, err } from '@flowtask/shared';
import { DomainError, attempt } from '../workspace/errors.js';
import { isWorkspaceRole } from '../workspace/role-policy.js';
import type {
  InvitationWithInviter,
  CreateInvitationInput,
  AcceptInvitationInput,
  RevokeInvitationInput,
  ListInvitationsOptions,
} from './types.js';

const INVITATION_EXPIRY_DAYS = 7;

export class InvitationService {
  constructor(private db: Database) {}

  /**
   * Create a new invitation to a workspace.
   * Supports both email-specific invitations and generic links (email = null).
   */
  async create(input: CreateInvitationInput): Promise<Result<InvitationWithInviter, Error>> {
    return attempt(async () => {
      // Check if workspace exists
      const [workspace] = await this.db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, input.workspaceId));

      if (!workspace) {
        return err(new Error('Workspace not found'));
      }

      // For email-specific invitations only:
      const emailLower = input.email ? input.email.toLowerCase() : null;

      if (emailLower) {
        // Check if user already exists and is already a member
        const [existingUser] = await this.db
          .select()
          .from(users)
          .where(eq(users.email, emailLower));

        if (existingUser) {
          const [existingMember] = await this.db
            .select()
            .from(workspaceMembers)
            .where(
              and(
                eq(workspaceMembers.workspaceId, input.workspaceId),
                eq(workspaceMembers.userId, existingUser.id)
              )
            );

          if (existingMember) {
            return err(new Error('User is already a member of this workspace'));
          }
        }

        // Check for existing pending invitation
        const [existingInvite] = await this.db
          .select()
          .from(workspaceInvitations)
          .where(
            and(
              eq(workspaceInvitations.workspaceId, input.workspaceId),
              eq(workspaceInvitations.email, emailLower),
              eq(workspaceInvitations.status, 'pending')
            )
          );

        if (existingInvite) {
          return err(new Error('An invitation for this email is already pending'));
        }
      }

      // Calculate expiry date
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + INVITATION_EXPIRY_DAYS);

      // Create the invitation
      const [invitation] = await this.db
        .insert(workspaceInvitations)
        .values({
          workspaceId: input.workspaceId,
          email: emailLower,
          role: input.role,
          invitedBy: input.invitedBy,
          maxUses: input.maxUses,
          usesCount: 0,
          expiresAt,
        })
        .returning();

      if (!invitation) {
        return err(new Error('Failed to create invitation'));
      }

      // Get inviter info
      const [inviter] = await this.db.select().from(users).where(eq(users.id, input.invitedBy));

      return ok({
        ...invitation,
        inviter: inviter || null,
        workspaceName: workspace.name,
      });
    });
  }

  /**
   * Get an invitation by token (public endpoint).
   */
  async getByToken(token: string): Promise<Result<InvitationWithInviter, Error>> {
    return attempt(async () => {
      const [invitation] = await this.db
        .select()
        .from(workspaceInvitations)
        .where(eq(workspaceInvitations.token, token));

      if (!invitation) {
        return err(new Error('Invitation not found'));
      }

      // Get workspace info
      const [workspace] = await this.db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, invitation.workspaceId));

      if (!workspace) {
        return err(new Error('Workspace not found'));
      }

      // Get inviter info
      let inviter = null;
      if (invitation.invitedBy) {
        const [user] = await this.db.select().from(users).where(eq(users.id, invitation.invitedBy));
        inviter = user || null;
      }

      return ok({
        ...invitation,
        inviter,
        workspaceName: workspace.name,
      });
    });
  }

  /**
   * List invitations for a workspace.
   */
  async listByWorkspace(
    options: ListInvitationsOptions
  ): Promise<Result<InvitationWithInviter[], Error>> {
    return attempt(async () => {
      const conditions = [eq(workspaceInvitations.workspaceId, options.workspaceId)];

      if (options.status) {
        conditions.push(eq(workspaceInvitations.status, options.status));
      }

      const invitations = await this.db
        .select()
        .from(workspaceInvitations)
        .where(and(...conditions))
        .orderBy(desc(workspaceInvitations.createdAt));

      // Get workspace info
      const [workspace] = await this.db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, options.workspaceId));

      if (!workspace) {
        return err(new Error('Workspace not found'));
      }

      // Get all inviters
      const inviterIds = [...new Set(invitations.map((i) => i.invitedBy).filter(Boolean))];
      const invitersMap = new Map<string, typeof users.$inferSelect>();

      if (inviterIds.length > 0) {
        const inviters = await Promise.all(
          inviterIds.map(async (id) => {
            const [user] = await this.db.select().from(users).where(eq(users.id, id!));
            return user;
          })
        );

        inviters.filter(Boolean).forEach((user) => {
          if (user) invitersMap.set(user.id, user);
        });
      }

      const result: InvitationWithInviter[] = invitations.map((invitation) => ({
        ...invitation,
        inviter: invitation.invitedBy ? invitersMap.get(invitation.invitedBy) || null : null,
        workspaceName: workspace.name,
      }));

      return ok(result);
    });
  }

  /**
   * Accept an invitation.
   * Supports both email-specific invitations and generic links.
   * For multi-use links, increments usage count instead of marking as accepted.
   */
  async accept(input: AcceptInvitationInput): Promise<Result<void, Error>> {
    return attempt(async () => {
      // One transaction with the invitation row locked (FOR UPDATE): concurrent
      // accepts of a multi-use link serialize here, so usesCount can never pass
      // maxUses and a single-use link admits exactly one member.
      const joined = await this.db.transaction(async (tx) => {
        const [invitation] = await tx
          .select()
          .from(workspaceInvitations)
          .where(eq(workspaceInvitations.token, input.token))
          .for('update');

        if (!invitation) throw new DomainError('NOT_FOUND', 'Invitation not found');

        // 'pending' is valid; 'exhausted' means the usage limit was reached.
        if (invitation.status !== 'pending') {
          if (invitation.status === 'exhausted') {
            throw new DomainError('CONFLICT', 'This invitation link has reached its usage limit');
          }
          throw new DomainError('CONFLICT', `Invitation is already ${invitation.status}`);
        }
        if (new Date() > new Date(invitation.expiresAt)) {
          throw new DomainError('BAD_REQUEST', 'Invitation has expired');
        }

        const currentUsesCount = invitation.usesCount ?? 0;
        if (invitation.maxUses !== null && currentUsesCount >= invitation.maxUses) {
          throw new DomainError('CONFLICT', 'This invitation link has reached its usage limit');
        }

        const [user] = await tx.select().from(users).where(eq(users.id, input.userId));
        if (!user) throw new DomainError('NOT_FOUND', 'User not found');

        // Email-specific invitations must match; generic ones (email = null) are open.
        if (
          invitation.email !== null &&
          user.email.toLowerCase() !== invitation.email.toLowerCase()
        ) {
          throw new DomainError(
            'FORBIDDEN',
            'This invitation was sent to a different email address'
          );
        }

        const role = invitation.role;
        if (!isWorkspaceRole(role)) {
          throw new DomainError('BAD_REQUEST', 'This invitation has an invalid role');
        }

        const [added] = await tx
          .insert(workspaceMembers)
          .values({ workspaceId: invitation.workspaceId, userId: input.userId, role })
          .onConflictDoNothing()
          .returning({ id: workspaceMembers.id });
        if (!added) throw new DomainError('CONFLICT', 'You are already a member of this workspace');

        const newUsesCount = currentUsesCount + 1;
        const isExhausted = invitation.maxUses !== null && newUsesCount >= invitation.maxUses;
        // Single-use (maxUses=1 or email-specific) becomes accepted; multi-use
        // links become exhausted at the limit and stay pending otherwise.
        const isSingleUse = invitation.email !== null || invitation.maxUses === 1;
        const newStatus = isSingleUse ? 'accepted' : isExhausted ? 'exhausted' : 'pending';

        await tx
          .update(workspaceInvitations)
          .set({
            status: newStatus,
            usesCount: newUsesCount,
            acceptedAt: isSingleUse ? new Date() : invitation.acceptedAt,
          })
          .where(eq(workspaceInvitations.id, invitation.id));
        return { workspaceId: invitation.workspaceId, role };
      });
      domainEvents.emit('member.joined', { ...joined, userId: input.userId });
      return ok(undefined);
    });
  }

  /**
   * Revoke an invitation.
   */
  async revoke(input: RevokeInvitationInput): Promise<Result<void, Error>> {
    return attempt(async () => {
      const [invitation] = await this.db
        .select()
        .from(workspaceInvitations)
        .where(eq(workspaceInvitations.id, input.invitationId));

      if (!invitation) {
        return err(new Error('Invitation not found'));
      }

      if (invitation.status !== 'pending') {
        return err(new Error(`Cannot revoke invitation that is already ${invitation.status}`));
      }

      await this.db
        .update(workspaceInvitations)
        .set({ status: 'revoked' })
        .where(eq(workspaceInvitations.id, input.invitationId));

      return ok(undefined);
    });
  }

  /**
   * Get an invitation by ID.
   */
  async getById(invitationId: string): Promise<Result<InvitationWithInviter, Error>> {
    return attempt(async () => {
      const [invitation] = await this.db
        .select()
        .from(workspaceInvitations)
        .where(eq(workspaceInvitations.id, invitationId));

      if (!invitation) {
        return err(new Error('Invitation not found'));
      }

      // Get workspace info
      const [workspace] = await this.db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, invitation.workspaceId));

      if (!workspace) {
        return err(new Error('Workspace not found'));
      }

      // Get inviter info
      let inviter = null;
      if (invitation.invitedBy) {
        const [user] = await this.db.select().from(users).where(eq(users.id, invitation.invitedBy));
        inviter = user || null;
      }

      return ok({
        ...invitation,
        inviter,
        workspaceName: workspace.name,
      });
    });
  }
}
