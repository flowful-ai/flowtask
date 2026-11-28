import { eq, and, or, desc, asc, inArray, lt, sql, SQL } from 'drizzle-orm';
import type { Database } from '../../db/index.js';
import {
  smartViews,
  smartViewShares,
  publicShares,
  publicSharePasswordAttempts,
  type NewPublicShare,
  type SmartView,
} from '../../db/index.js';
import type { Result } from '@flowtask/shared';
import { ok, err, groupBy } from '@flowtask/shared';
import type {
  SmartViewWithRelations,
  SmartViewCreateInput,
  SmartViewUpdateInput,
  PublicShareCreateInput,
  SmartViewShareInput,
  SmartViewListOptions,
} from './types.js';
import { FilterEngine } from './filter-engine.js';
import { DomainError, attempt } from '../workspace/errors.js';
import { isUuid } from '../workspace/authorization.js';

/**
 * Share-password brute-force limits (fixed 15 minute windows).
 * Attempts are counted *before* the password is checked, so parallel guesses
 * cannot slip past the limit. The per-token counter is independent of the
 * client IP, which bounds guessing even from many addresses.
 */
export const SHARE_PASSWORD_LIMITS = {
  windowSeconds: 15 * 60,
  perIpAndToken: 10,
  perToken: 50,
} as const;

export interface PasswordAttemptDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

async function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, { algorithm: 'bcrypt', cost: 12 });
}

async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return Bun.password.verify(password, hash);
}

export class SmartViewService {
  constructor(private db: Database) {}

  /**
   * Create a new smart view.
   */
  async create(input: SmartViewCreateInput): Promise<Result<SmartViewWithRelations, Error>> {
    return attempt(async () => {
      // Validate filters if provided
      if (input.filters) {
        const validation = FilterEngine.validate(input.filters);
        if (!validation.valid) {
          return err(
            new DomainError('BAD_REQUEST', `Invalid filters: ${validation.errors.join(', ')}`)
          );
        }
      }

      const normalizedGroupBy = input.groupBy && input.groupBy !== 'none' ? input.groupBy : 'state';
      const normalizedSecondaryGroupByRaw =
        input.secondaryGroupBy && input.secondaryGroupBy !== 'none' ? input.secondaryGroupBy : null;
      const normalizedSecondaryGroupBy =
        normalizedSecondaryGroupByRaw === normalizedGroupBy ? null : normalizedSecondaryGroupByRaw;

      const [view] = await this.db
        .insert(smartViews)
        .values({
          workspaceId: input.workspaceId,
          createdBy: input.createdBy,
          name: input.name,
          description: input.description || null,
          icon: input.icon || null,
          filters: input.filters || { operator: 'AND', conditions: [] },
          displayType: input.displayType || 'kanban',
          groupBy: normalizedGroupBy,
          secondaryGroupBy: normalizedSecondaryGroupBy,
          sortBy: input.sortBy || 'position',
          sortOrder: input.sortOrder || 'asc',
          visibleFields: input.visibleFields || null,
          isPersonal: input.isPersonal || false,
        })
        .returning();

      if (!view) {
        return err(new Error('Failed to create smart view'));
      }

      return this.getById(view.id);
    });
  }

  /**
   * Get a smart view by ID with all relations.
   */
  async getById(viewId: string): Promise<Result<SmartViewWithRelations, Error>> {
    return attempt(async () => {
      if (!isUuid(viewId)) {
        return err(new DomainError('NOT_FOUND', 'Smart view not found'));
      }
      const rows = await this.db.select().from(smartViews).where(eq(smartViews.id, viewId));
      const [view] = await this.hydrate(rows);

      if (!view) {
        return err(new DomainError('NOT_FOUND', 'Smart view not found'));
      }
      return ok(view);
    });
  }

  /** Attach user shares and public shares to smart view rows. */
  private async hydrate(rows: SmartView[]): Promise<SmartViewWithRelations[]> {
    const viewIds = rows.map((v) => v.id);
    if (viewIds.length === 0) return [];

    const [allShares, allPublicShares] = await Promise.all([
      this.db.select().from(smartViewShares).where(inArray(smartViewShares.smartViewId, viewIds)),
      this.db.select().from(publicShares).where(inArray(publicShares.smartViewId, viewIds)),
    ]);
    const sharesMap = groupBy(allShares, (share) => share.smartViewId);
    const publicSharesMap = groupBy(allPublicShares, (share) => share.smartViewId);

    return rows.map((view) => ({
      ...view,
      shares: sharesMap.get(view.id) ?? [],
      publicShares: publicSharesMap.get(view.id) ?? [],
    }));
  }

  /**
   * Update a smart view.
   */
  async update(
    viewId: string,
    input: SmartViewUpdateInput
  ): Promise<Result<SmartViewWithRelations, Error>> {
    return attempt(async () => {
      // Validate filters if provided
      if (input.filters) {
        const validation = FilterEngine.validate(input.filters);
        if (!validation.valid) {
          return err(
            new DomainError('BAD_REQUEST', `Invalid filters: ${validation.errors.join(', ')}`)
          );
        }
      }

      const updateData: Record<string, unknown> = {
        updatedAt: new Date(),
      };

      if (input.name !== undefined) updateData.name = input.name;
      if (input.description !== undefined) updateData.description = input.description;
      if (input.icon !== undefined) updateData.icon = input.icon;
      if (input.filters !== undefined) updateData.filters = input.filters;
      if (input.displayType !== undefined) updateData.displayType = input.displayType;
      if (input.groupBy !== undefined) {
        const normalizedGroupBy =
          input.groupBy === 'none' || input.groupBy === null ? 'state' : input.groupBy;
        updateData.groupBy = normalizedGroupBy;

        if (input.secondaryGroupBy !== undefined) {
          const normalizedSecondary =
            input.secondaryGroupBy === 'none' ? null : input.secondaryGroupBy;
          updateData.secondaryGroupBy =
            normalizedSecondary === normalizedGroupBy ? null : normalizedSecondary;
        }
      } else if (input.secondaryGroupBy !== undefined) {
        updateData.secondaryGroupBy =
          input.secondaryGroupBy === 'none' ? null : input.secondaryGroupBy;
      }
      if (input.sortBy !== undefined) updateData.sortBy = input.sortBy;
      if (input.sortOrder !== undefined) updateData.sortOrder = input.sortOrder;
      if (input.visibleFields !== undefined) updateData.visibleFields = input.visibleFields;
      if (input.isPersonal !== undefined) updateData.isPersonal = input.isPersonal;

      const [updated] = await this.db
        .update(smartViews)
        .set(updateData)
        .where(eq(smartViews.id, viewId))
        .returning();

      if (!updated) {
        return err(new Error('Failed to update smart view'));
      }

      return this.getById(viewId);
    });
  }

  /**
   * Delete a smart view.
   */
  async delete(viewId: string): Promise<Result<void, Error>> {
    return attempt(async () => {
      await this.db.delete(smartViews).where(eq(smartViews.id, viewId));
      return ok(undefined);
    });
  }

  /**
   * List smart views with filtering.
   */
  async list(options: SmartViewListOptions = {}): Promise<Result<SmartViewWithRelations[], Error>> {
    return attempt(async () => {
      const { filters = {}, sortBy = 'name', sortOrder = 'asc' } = options;

      // Build where conditions
      const conditions: SQL[] = [];

      if (filters.workspaceId) {
        conditions.push(eq(smartViews.workspaceId, filters.workspaceId));
      }

      if (filters.createdBy) {
        conditions.push(eq(smartViews.createdBy, filters.createdBy));
      }

      if (filters.isPersonal !== undefined) {
        conditions.push(eq(smartViews.isPersonal, filters.isPersonal));
      }

      // If filtering by user, include:
      // 1. Non-personal views (team views visible to all workspace members)
      // 2. Personal views created by the user
      // 3. Views explicitly shared with the user
      if (filters.userId && filters.includeShared) {
        const sharedViewIds = await this.db
          .select({ smartViewId: smartViewShares.smartViewId })
          .from(smartViewShares)
          .where(eq(smartViewShares.sharedWithUserId, filters.userId));

        const sharedIds = sharedViewIds.map((r) => r.smartViewId);

        const visibilityConditions = [
          // Non-personal views are visible to everyone in the workspace
          eq(smartViews.isPersonal, false),
          // Personal views created by the user
          and(eq(smartViews.isPersonal, true), eq(smartViews.createdBy, filters.userId)),
        ];

        // Views explicitly shared with the user
        if (sharedIds.length > 0) {
          visibilityConditions.push(inArray(smartViews.id, sharedIds));
        }

        conditions.push(or(...visibilityConditions)!);
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      // Build sort clause
      const sortColumn = {
        name: smartViews.name,
        created_at: smartViews.createdAt,
        updated_at: smartViews.updatedAt,
      }[sortBy];

      const orderFn = sortOrder === 'desc' ? desc : asc;

      // Get views
      const viewRows = await this.db
        .select()
        .from(smartViews)
        .where(whereClause)
        .orderBy(orderFn(sortColumn));

      return ok(await this.hydrate(viewRows));
    });
  }

  // === Smart View Sharing ===

  /**
   * Share a smart view with a user.
   */
  async share(
    input: SmartViewShareInput
  ): Promise<Result<typeof smartViewShares.$inferSelect, Error>> {
    return attempt(async () => {
      const [share] = await this.db
        .insert(smartViewShares)
        .values({
          smartViewId: input.smartViewId,
          sharedWithUserId: input.sharedWithUserId,
          permission: input.permission,
        })
        .onConflictDoUpdate({
          target: [smartViewShares.smartViewId, smartViewShares.sharedWithUserId],
          set: { permission: input.permission },
        })
        .returning();

      if (!share) {
        return err(new Error('Failed to share smart view'));
      }

      return ok(share);
    });
  }

  /**
   * Remove a share from a smart view.
   */
  async unshare(smartViewId: string, userId: string): Promise<Result<void, Error>> {
    return attempt(async () => {
      await this.db
        .delete(smartViewShares)
        .where(
          and(
            eq(smartViewShares.smartViewId, smartViewId),
            eq(smartViewShares.sharedWithUserId, userId)
          )
        );

      return ok(undefined);
    });
  }

  // === Public Sharing ===

  /**
   * Create a public share link for a smart view.
   */
  async createPublicShare(
    input: PublicShareCreateInput
  ): Promise<Result<typeof publicShares.$inferSelect, Error>> {
    return attempt(async () => {
      const values: NewPublicShare = {
        smartViewId: input.smartViewId,
        createdBy: input.createdBy,
        displayTypeOverride: input.displayTypeOverride,
        hideFields: input.hideFields,
        expiresAt: input.expiresAt,
        maxAccessCount: input.maxAccessCount,
        passwordHash: input.password ? await hashPassword(input.password) : null,
        showExternalLinks: input.showExternalLinks ?? false,
      };

      const [share] = await this.db.insert(publicShares).values(values).returning();

      if (!share) {
        return err(new Error('Failed to create public share'));
      }

      return ok(share);
    });
  }

  /**
   * Get a public share by token.
   */
  async getPublicShareByToken(
    token: string
  ): Promise<Result<typeof publicShares.$inferSelect, Error>> {
    return attempt(async () => {
      if (!isUuid(token)) {
        return err(new DomainError('NOT_FOUND', 'Public share not found'));
      }
      const [share] = await this.db
        .select()
        .from(publicShares)
        .where(eq(publicShares.token, token));

      if (!share) {
        return err(new DomainError('NOT_FOUND', 'Public share not found'));
      }

      // Check if active
      if (!share.isActive) {
        return err(new DomainError('NOT_FOUND', 'Public share is disabled'));
      }

      // Check expiration
      if (share.expiresAt && share.expiresAt < new Date()) {
        return err(new DomainError('NOT_FOUND', 'Public share has expired'));
      }

      // Check access count
      if (share.maxAccessCount && share.accessCount >= share.maxAccessCount) {
        return err(new DomainError('NOT_FOUND', 'Public share has reached maximum access count'));
      }

      return ok(share);
    });
  }

  /**
   * Verify password for a protected public share.
   */
  async verifyPublicSharePassword(
    token: string,
    password: string
  ): Promise<Result<boolean, Error>> {
    return attempt(async () => {
      const shareResult = await this.getPublicShareByToken(token);
      if (!shareResult.ok) {
        return shareResult;
      }

      const share = shareResult.value;
      if (!share.passwordHash) {
        return ok(true); // No password required
      }

      const valid = await verifyPassword(password, share.passwordHash);
      return ok(valid);
    });
  }

  /**
   * Count a share-password attempt for (token) and (ip, token) before the
   * password is verified. Returns whether verification may proceed.
   */
  async beginPasswordAttempt(
    token: string,
    ip: string
  ): Promise<Result<PasswordAttemptDecision, Error>> {
    return attempt(async () => {
      const [perToken, perIp] = await Promise.all([
        this.incrementAttempt(`token:${token}`),
        this.incrementAttempt(`ip:${ip}:${token}`),
      ]);

      const blocked = [
        perToken.attempts > SHARE_PASSWORD_LIMITS.perToken ? perToken.retryAfterSeconds : 0,
        perIp.attempts > SHARE_PASSWORD_LIMITS.perIpAndToken ? perIp.retryAfterSeconds : 0,
      ];
      const retryAfterSeconds = Math.max(...blocked);
      return ok({ allowed: retryAfterSeconds === 0, retryAfterSeconds });
    });
  }

  /**
   * Settle an attempt after verification. A success clears the (ip, token)
   * counter and gives back the per-token slot it used; failures stay counted.
   */
  async settlePasswordAttempt(
    token: string,
    ip: string,
    success: boolean
  ): Promise<Result<void, Error>> {
    return attempt(async () => {
      if (success) {
        await this.db
          .delete(publicSharePasswordAttempts)
          .where(eq(publicSharePasswordAttempts.key, `ip:${ip}:${token}`));
        await this.db
          .update(publicSharePasswordAttempts)
          .set({ attempts: sql`GREATEST(${publicSharePasswordAttempts.attempts} - 1, 0)` })
          .where(eq(publicSharePasswordAttempts.key, `token:${token}`));
      }
      // Opportunistic cleanup of expired windows.
      if (Math.random() < 0.05) {
        await this.db
          .delete(publicSharePasswordAttempts)
          .where(lt(publicSharePasswordAttempts.windowExpiresAt, sql`now()`));
      }
      return ok(undefined);
    });
  }

  private async incrementAttempt(
    key: string
  ): Promise<{ attempts: number; retryAfterSeconds: number }> {
    const window = sql`now() + make_interval(secs => ${SHARE_PASSWORD_LIMITS.windowSeconds})`;
    const expired = sql`${publicSharePasswordAttempts.windowExpiresAt} <= now()`;
    const [row] = await this.db
      .insert(publicSharePasswordAttempts)
      .values({ key, attempts: 1, windowExpiresAt: window })
      .onConflictDoUpdate({
        target: publicSharePasswordAttempts.key,
        set: {
          attempts: sql`CASE WHEN ${expired} THEN 1 ELSE ${publicSharePasswordAttempts.attempts} + 1 END`,
          windowExpiresAt: sql`CASE WHEN ${expired} THEN ${window} ELSE ${publicSharePasswordAttempts.windowExpiresAt} END`,
        },
      })
      .returning({
        attempts: publicSharePasswordAttempts.attempts,
        retryAfterSeconds: sql<number>`GREATEST(CEIL(EXTRACT(EPOCH FROM (${publicSharePasswordAttempts.windowExpiresAt} - now()))), 1)::int`,
      });
    return {
      attempts: row?.attempts ?? 1,
      retryAfterSeconds: row?.retryAfterSeconds ?? SHARE_PASSWORD_LIMITS.windowSeconds,
    };
  }

  /**
   * Record an access to a public share.
   */
  async recordPublicShareAccess(token: string): Promise<Result<void, Error>> {
    return attempt(async () => {
      await this.db
        .update(publicShares)
        .set({
          accessCount: sql`${publicShares.accessCount} + 1`,
          lastAccessedAt: new Date(),
        })
        .where(eq(publicShares.token, token));

      return ok(undefined);
    });
  }

  /**
   * Disable a public share. Scoped to smartViewId so a share can only be
   * disabled through the view that owns it (prevents cross-view/tenant IDOR).
   */
  async disablePublicShare(smartViewId: string, shareId: string): Promise<Result<void, Error>> {
    return attempt(async () => {
      await this.db
        .update(publicShares)
        .set({ isActive: false })
        .where(and(eq(publicShares.id, shareId), eq(publicShares.smartViewId, smartViewId)));

      return ok(undefined);
    });
  }

  /**
   * Delete a public share. Scoped to smartViewId so a share can only be
   * deleted through the view that owns it (prevents cross-view/tenant IDOR).
   */
  async deletePublicShare(smartViewId: string, shareId: string): Promise<Result<void, Error>> {
    return attempt(async () => {
      await this.db
        .delete(publicShares)
        .where(and(eq(publicShares.id, shareId), eq(publicShares.smartViewId, smartViewId)));
      return ok(undefined);
    });
  }
}
