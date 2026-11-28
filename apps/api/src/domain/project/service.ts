import { domainEvents } from '../events/bus.js';
import { escapeLike } from '@flowtask/shared';
import { eq, and, sql, desc, asc, like, inArray, SQL } from 'drizzle-orm';
import type { Database, Project } from '../../db/index.js';
import {
  projects,
  taskStates,
  labels,
  projectIntegrations,
  tasks,
  projectMembers,
  users,
  workspaceMembers,
} from '../../db/index.js';
import { generatePosition, groupBy, positionAfter } from '@flowtask/shared';
import { DEFAULT_TASK_STATES } from '@flowtask/shared';
import type { Result } from '@flowtask/shared';
import { ok, err } from '@flowtask/shared';
import type {
  ProjectWithRelations,
  ProjectCreateInput,
  ProjectUpdateInput,
  TaskStateCreateInput,
  TaskStateUpdateInput,
  LabelCreateInput,
  LabelUpdateInput,
  ProjectListOptions,
} from './types.js';
import { DomainError, attempt } from '../workspace/errors.js';
import { isUuid, projectAclAllows } from '../workspace/authorization.js';
import { isAdminRole } from '../workspace/role-policy.js';

/** The fields a task state or label update sets, or null when it sets none. */
function nameColorPatch(
  input: TaskStateUpdateInput | LabelUpdateInput
): { name?: string; color?: string } | null {
  const patch: { name?: string; color?: string } = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.color !== undefined) patch.color = input.color;
  return Object.keys(patch).length > 0 ? patch : null;
}

export class ProjectService {
  constructor(private db: Database) {}

  /**
   * Create a new project with default task states.
   */
  async create(input: ProjectCreateInput): Promise<Result<ProjectWithRelations, Error>> {
    return attempt(async () => {
      // Check for duplicate identifier
      const [existing] = await this.db
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.workspaceId, input.workspaceId),
            eq(projects.identifier, input.identifier)
          )
        );

      if (existing) {
        return err(
          new DomainError(
            'CONFLICT',
            `Project with identifier "${input.identifier}" already exists`
          )
        );
      }

      // Create the project
      const [project] = await this.db
        .insert(projects)
        .values({
          workspaceId: input.workspaceId,
          name: input.name,
          identifier: input.identifier,
          description: input.description || null,
          icon: input.icon || null,
          createdBy: input.createdBy,
        })
        .returning();

      if (!project) {
        return err(new Error('Failed to create project'));
      }

      // Create default task states
      let position = generatePosition();
      const stateValues = DEFAULT_TASK_STATES.map((state) => {
        const value = {
          projectId: project.id,
          name: state.name,
          category: state.category,
          position,
          color: state.color,
        };
        position = positionAfter(position);
        return value;
      });

      await this.db.insert(taskStates).values(stateValues);

      await this.emitUpdated(project.id, true, input.workspaceId);
      return this.getById(project.id);
    });
  }

  /**
   * Get a project by ID with all relations.
   */
  async getById(projectId: string): Promise<Result<ProjectWithRelations, Error>> {
    return attempt(async () => {
      if (!isUuid(projectId)) {
        return err(new DomainError('NOT_FOUND', 'Project not found'));
      }
      const rows = await this.db.select().from(projects).where(eq(projects.id, projectId));
      const [project] = await this.hydrate(rows);

      if (!project) {
        return err(new DomainError('NOT_FOUND', 'Project not found'));
      }
      return ok(project);
    });
  }

  /** Attach task states, labels, integrations and task counts to project rows. */
  private async hydrate(rows: Project[]): Promise<ProjectWithRelations[]> {
    const projectIds = rows.map((p) => p.id);
    if (projectIds.length === 0) return [];

    const [allStates, allLabels, allIntegrations, taskCounts] = await Promise.all([
      this.db
        .select()
        .from(taskStates)
        .where(inArray(taskStates.projectId, projectIds))
        .orderBy(asc(taskStates.position)),
      this.db
        .select()
        .from(labels)
        .where(inArray(labels.projectId, projectIds))
        .orderBy(asc(labels.name)),
      this.db
        .select()
        .from(projectIntegrations)
        .where(inArray(projectIntegrations.projectId, projectIds)),
      this.db
        .select({ projectId: tasks.projectId, count: sql<number>`COUNT(*)::int` })
        .from(tasks)
        .where(inArray(tasks.projectId, projectIds))
        .groupBy(tasks.projectId),
    ]);

    const statesMap = groupBy(allStates, (s) => s.projectId);
    const labelsMap = groupBy(allLabels, (l) => l.projectId);
    const integrationsMap = groupBy(allIntegrations, (i) => i.projectId);
    const taskCountMap = new Map(taskCounts.map((tc) => [tc.projectId, tc.count]));

    return rows.map((project) => ({
      ...project,
      taskStates: statesMap.get(project.id) ?? [],
      labels: labelsMap.get(project.id) ?? [],
      integrations: integrationsMap.get(project.id) ?? [],
      taskCount: taskCountMap.get(project.id) ?? 0,
    }));
  }

  /**
   * Update a project.
   */
  async update(
    projectId: string,
    input: ProjectUpdateInput
  ): Promise<Result<ProjectWithRelations, Error>> {
    return attempt(async () => {
      const updateData: Record<string, unknown> = {
        updatedAt: new Date(),
      };

      if (input.name !== undefined) updateData.name = input.name;
      if (input.description !== undefined) updateData.description = input.description;
      if (input.icon !== undefined) updateData.icon = input.icon;
      if (input.isArchived !== undefined) updateData.isArchived = input.isArchived;

      const [updated] = await this.db
        .update(projects)
        .set(updateData)
        .where(eq(projects.id, projectId))
        .returning();

      if (!updated) {
        return err(new Error('Failed to update project'));
      }

      await this.emitUpdated(projectId);
      return this.getById(projectId);
    });
  }

  /**
   * Delete a project (cascades to all related data).
   */
  async delete(projectId: string): Promise<Result<void, Error>> {
    return attempt(async () => {
      const [deleted] = await this.db
        .delete(projects)
        .where(eq(projects.id, projectId))
        .returning({ workspaceId: projects.workspaceId });
      if (deleted) await this.emitUpdated(projectId, true, deleted.workspaceId);
      return ok(undefined);
    });
  }

  /**
   * List projects with filtering.
   */
  async list(options: ProjectListOptions = {}): Promise<Result<ProjectWithRelations[], Error>> {
    return attempt(async () => {
      const { filters = {}, sortBy = 'name', sortOrder = 'asc' } = options;

      // Build where conditions
      const conditions: SQL[] = [];

      if (filters.workspaceId) {
        conditions.push(eq(projects.workspaceId, filters.workspaceId));
      }

      if (!filters.includeArchived) {
        conditions.push(eq(projects.isArchived, false));
      }

      if (filters.search) {
        conditions.push(like(projects.name, `%${escapeLike(filters.search)}%`));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      // Build sort clause
      const sortColumn = {
        name: projects.name,
        created_at: projects.createdAt,
        updated_at: projects.updatedAt,
      }[sortBy];

      const orderFn = sortOrder === 'desc' ? desc : asc;

      // Get projects
      const projectRows = await this.db
        .select()
        .from(projects)
        .where(whereClause)
        .orderBy(orderFn(sortColumn));

      // Filter by access control if userId and role are provided
      let filteredRows = projectRows;
      if (filters.userId && filters.workspaceRole && !isAdminRole(filters.workspaceRole)) {
        // Members need access checks; owners/admins see everything
        const restrictedProjectIds = filteredRows
          .filter((p) => p.access !== 'all')
          .map((p) => p.id);

        if (restrictedProjectIds.length > 0) {
          // Get project_members entries for this user among restricted projects
          const memberEntries = await this.db
            .select({ projectId: projectMembers.projectId })
            .from(projectMembers)
            .where(
              and(
                inArray(projectMembers.projectId, restrictedProjectIds),
                eq(projectMembers.userId, filters.userId)
              )
            );
          const memberOfSet = new Set(memberEntries.map((m) => m.projectId));

          filteredRows = filteredRows.filter((p) =>
            projectAclAllows(p.access, 'member', memberOfSet.has(p.id))
          );
        }
      }

      return ok(await this.hydrate(filteredRows));
    });
  }

  // === Task State Management ===

  /**
   * Create a new task state.
   */
  async createTaskState(
    input: TaskStateCreateInput
  ): Promise<Result<typeof taskStates.$inferSelect, Error>> {
    return attempt(async () => {
      // Get the last position
      const [lastState] = await this.db
        .select({ position: taskStates.position })
        .from(taskStates)
        .where(eq(taskStates.projectId, input.projectId))
        .orderBy(desc(taskStates.position))
        .limit(1);

      const position = positionAfter(lastState?.position);

      const [state] = await this.db
        .insert(taskStates)
        .values({
          projectId: input.projectId,
          name: input.name,
          category: input.category,
          position,
          color: input.color || null,
        })
        .returning();

      if (!state) {
        return err(new Error('Failed to create task state'));
      }

      await this.emitUpdated(input.projectId);
      return ok(state);
    });
  }

  /**
   * Update a task state. Scoped to `projectId` so a state of another project
   * (or workspace) can never be modified through this project.
   */
  async updateTaskState(
    projectId: string,
    stateId: string,
    input: TaskStateUpdateInput
  ): Promise<Result<typeof taskStates.$inferSelect, Error>> {
    const scope = and(eq(taskStates.id, stateId), eq(taskStates.projectId, projectId));
    const patch = nameColorPatch(input);
    return this.writeProjectRow(projectId, stateId, 'Task state not found', async () => {
      const [state] = patch
        ? await this.db.update(taskStates).set(patch).where(scope).returning()
        : await this.db.select().from(taskStates).where(scope);
      return state;
    });
  }

  /**
   * Delete a task state of `projectId` (its tasks get a null state).
   */
  async deleteTaskState(projectId: string, stateId: string): Promise<Result<void, Error>> {
    const scope = and(eq(taskStates.id, stateId), eq(taskStates.projectId, projectId));
    const result = await this.writeProjectRow(projectId, stateId, 'Task state not found', () =>
      this.db.transaction(async (tx) => {
        const [state] = await tx
          .select({ id: taskStates.id })
          .from(taskStates)
          .where(scope)
          .for('update');
        if (!state) return undefined;
        // Before the delete: the FK's ON DELETE SET NULL would leave nothing
        // matching `state_id = stateId` afterwards, and completedAt stale.
        await tx
          .update(tasks)
          .set({ stateId: null, completedAt: null })
          .where(eq(tasks.stateId, stateId));
        await tx.delete(taskStates).where(scope);
        return state;
      })
    );
    return result.ok ? ok(undefined) : result;
  }

  // === Label Management ===

  /**
   * Create a new label.
   */
  async createLabel(input: LabelCreateInput): Promise<Result<typeof labels.$inferSelect, Error>> {
    return attempt(async () => {
      const [label] = await this.db
        .insert(labels)
        .values({
          projectId: input.projectId,
          name: input.name,
          color: input.color || null,
        })
        .returning();

      if (!label) {
        return err(new Error('Failed to create label'));
      }

      await this.emitUpdated(input.projectId);
      return ok(label);
    });
  }

  /**
   * Update a label. Scoped to `projectId` (see updateTaskState).
   */
  async updateLabel(
    projectId: string,
    labelId: string,
    input: LabelUpdateInput
  ): Promise<Result<typeof labels.$inferSelect, Error>> {
    const scope = and(eq(labels.id, labelId), eq(labels.projectId, projectId));
    const patch = nameColorPatch(input);
    return this.writeProjectRow(projectId, labelId, 'Label not found', async () => {
      const [label] = patch
        ? await this.db.update(labels).set(patch).where(scope).returning()
        : await this.db.select().from(labels).where(scope);
      return label;
    });
  }

  /**
   * Delete a label of `projectId` (removes it from all tasks).
   */
  async deleteLabel(projectId: string, labelId: string): Promise<Result<void, Error>> {
    const result = await this.writeProjectRow(projectId, labelId, 'Label not found', async () => {
      const [deleted] = await this.db
        .delete(labels)
        .where(and(eq(labels.id, labelId), eq(labels.projectId, projectId)))
        .returning({ id: labels.id });
      return deleted;
    });
    return result.ok ? ok(undefined) : result;
  }

  /**
   * Run `write` on one task state or label of `projectId`. A malformed id, or
   * a row `write` does not find (undefined), is NOT_FOUND with `notFound`;
   * otherwise `project.updated` is emitted and the row returned.
   */
  private async writeProjectRow<T>(
    projectId: string,
    id: string,
    notFound: string,
    write: () => Promise<T | undefined>
  ): Promise<Result<T, Error>> {
    return attempt(async () => {
      const row = isUuid(id) ? await write() : undefined;
      if (row === undefined) return err(new DomainError('NOT_FOUND', notFound));
      await this.emitUpdated(projectId);
      return ok(row);
    });
  }

  // === Access Control ===

  /**
   * Emit `project.updated` after a committed change (realtime refresh, and an
   * access refresh when `accessChanged`).
   */
  private async emitUpdated(
    projectId: string,
    accessChanged = false,
    workspaceId?: string
  ): Promise<void> {
    let resolvedWorkspaceId = workspaceId;
    if (!resolvedWorkspaceId) {
      const [row] = await this.db
        .select({ workspaceId: projects.workspaceId })
        .from(projects)
        .where(eq(projects.id, projectId));
      resolvedWorkspaceId = row?.workspaceId;
    }
    if (!resolvedWorkspaceId) return;
    domainEvents.emit('project.updated', {
      workspaceId: resolvedWorkspaceId,
      projectId,
      accessChanged,
    });
  }

  /**
   * Get project members with user details.
   */
  async getMembers(projectId: string): Promise<
    Result<
      {
        id: string;
        projectId: string;
        userId: string;
        createdAt: Date;
        user: { id: string; email: string; name: string | null; avatarUrl: string | null };
      }[],
      Error
    >
  > {
    return attempt(async () => {
      const rows = await this.db
        .select({
          id: projectMembers.id,
          projectId: projectMembers.projectId,
          userId: projectMembers.userId,
          createdAt: projectMembers.createdAt,
          user: {
            id: users.id,
            email: users.email,
            name: users.name,
            avatarUrl: users.avatarUrl,
          },
        })
        .from(projectMembers)
        .innerJoin(users, eq(projectMembers.userId, users.id))
        .where(eq(projectMembers.projectId, projectId));

      return ok(rows);
    });
  }

  /**
   * Set the access mode and member list for a project.
   * If access is not 'members', the members list is cleared.
   */
  async setAccess(
    projectId: string,
    access: 'all' | 'admin' | 'members',
    userIds?: string[]
  ): Promise<Result<void, Error>> {
    return attempt(async () => {
      const uniqueUserIds = [...new Set(userIds ?? [])];
      if (access === 'members' && uniqueUserIds.length > 0) {
        const [project] = await this.db
          .select({ workspaceId: projects.workspaceId })
          .from(projects)
          .where(eq(projects.id, projectId));
        if (!project) {
          return err(new DomainError('NOT_FOUND', 'Project not found'));
        }
        const memberRows = await this.db
          .select({ userId: workspaceMembers.userId })
          .from(workspaceMembers)
          .where(
            and(
              eq(workspaceMembers.workspaceId, project.workspaceId),
              inArray(workspaceMembers.userId, uniqueUserIds)
            )
          );
        if (memberRows.length !== uniqueUserIds.length) {
          return err(
            new DomainError('BAD_REQUEST', 'All project members must be workspace members')
          );
        }
      }

      await this.db.transaction(async (tx) => {
        // Update access column
        await tx
          .update(projects)
          .set({ access, updatedAt: new Date() })
          .where(eq(projects.id, projectId));

        // Clear existing members
        await tx.delete(projectMembers).where(eq(projectMembers.projectId, projectId));

        // Insert new members if access === 'members' and userIds provided
        if (access === 'members' && uniqueUserIds.length > 0) {
          await tx.insert(projectMembers).values(
            uniqueUserIds.map((userId) => ({
              projectId,
              userId,
            }))
          );
        }
      });

      await this.emitUpdated(projectId, true);
      return ok(undefined);
    });
  }
}
