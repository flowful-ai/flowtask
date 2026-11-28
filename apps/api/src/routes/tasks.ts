import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getDatabase } from '../db/index.js';
import { TaskService } from '../domain/index.js';
import { hasPermission } from '../auth/index.js';
import {
  CreateTaskSchema,
  UpdateTaskSchema,
  MoveTaskSchema,
  LinkTaskGitHubPrSchema,
  TaskPrioritySchema,
  type Result,
} from '@flowtask/shared';
import {
  TaskGitHubLinkError,
  TaskGitHubLinkService,
} from '../services/task-github-link-service.js';
import { GitHubRepoRefSchema, LinkTaskGitHubIssueSchema } from '@flowtask/shared';
import { VALID_TASK_SORT_BY, VALID_TASK_SORT_ORDER } from '../domain/smart-view/task-list.js';
import { requireProject, requireTask } from '../lib/authorize.js';
import {
  badRequest,
  forbidden,
  fromResult,
  handleRouteError,
  toAppError,
  validationHook,
  AppError,
  type ResultFallback,
} from '../lib/responses.js';

// Validates and coerces task-list query params. Keeps invalid values out of the
// service layer and clamps `limit` so a client can't request an unbounded page.
// Sort vocabularies are shared with smart-view query execution so they can't drift.
const TaskListQuerySchema = z.object({
  priority: TaskPrioritySchema.optional(),
  stateId: z.string().uuid().optional(),
  assigneeId: z.string().uuid().optional(),
  labelId: z.string().uuid().optional(),
  /** A task id lists its sub-tasks; "none" lists top-level tasks only. */
  parentId: z.union([z.string().uuid(), z.literal('none')]).optional(),
  search: z.string().max(200).optional(),
  sortBy: z.enum(VALID_TASK_SORT_BY).default('position'),
  sortOrder: z.enum(VALID_TASK_SORT_ORDER).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const tasks = new Hono();
tasks.onError(handleRouteError);

const db = getDatabase();
const taskService = new TaskService(db);
const taskGitHubLinkService = new TaskGitHubLinkService(db);

type RouteErrorOverrides = Partial<Record<string, { code: string; message: string }>>;

/**
 * TaskService validates foreign ids itself; these keep the codes and messages
 * the routes answered with when they ran the same checks first.
 */
const TASK_VALIDATION_ERRORS: RouteErrorOverrides = {
  INVALID_STATE: { code: 'INVALID_STATE', message: 'Invalid state for this project' },
  INVALID_LABEL: { code: 'INVALID_LABEL', message: 'Invalid labels for this project' },
  INVALID_ASSIGNEE: {
    code: 'INVALID_ASSIGNEE',
    message: 'Assignees must be members with access to this project',
  },
};
const ADD_ASSIGNEE_ERRORS: RouteErrorOverrides = {
  INVALID_ASSIGNEE: {
    code: 'INVALID_ASSIGNEE',
    message: 'Assignee must be a member with access to this project',
  },
};
const ADD_LABEL_ERRORS: RouteErrorOverrides = {
  INVALID_LABEL: { code: 'INVALID_LABEL', message: 'Invalid label for this project' },
};
const MOVE_VALIDATION_ERRORS: RouteErrorOverrides = {
  INVALID_STATE: {
    code: 'CROSS_PROJECT_MOVE',
    message: 'Cannot move task to a state from a different project',
  },
};

/** `fromResult`, answering the service's validation errors with the route's wording. */
function fromTaskResult<T>(
  result: Result<T, Error>,
  fallback: ResultFallback,
  overrides: RouteErrorOverrides = TASK_VALIDATION_ERRORS
): T {
  if (result.ok) return result.value;
  const error = toAppError(result.error, fallback);
  const override = overrides[error.code];
  throw override ? badRequest(override.message, override.code) : error;
}

// List tasks
tasks.get('/', async (c) => {
  const { project } = await requireProject(c, c.req.query('projectId'), 'task:read');

  // Drop present-but-empty params ("?sortBy=") so the schema defaults apply
  // instead of failing the enum/number validation. Unknown keys are stripped.
  const parsedQuery = TaskListQuerySchema.safeParse(
    Object.fromEntries(Object.entries(c.req.query()).filter(([, value]) => value !== ''))
  );
  if (!parsedQuery.success) {
    throw badRequest('Invalid query parameters', 'INVALID_QUERY');
  }
  const {
    priority,
    stateId,
    assigneeId,
    labelId,
    parentId,
    search,
    sortBy,
    sortOrder,
    page,
    limit,
  } = parsedQuery.data;

  const result = fromResult(
    await taskService.list({
      filters: {
        projectId: project.id,
        stateId,
        assigneeId,
        labelId,
        ...(parentId ? { parentId: parentId === 'none' ? null : parentId } : {}),
        priority,
        search,
        includeDeleted: c.req.query('includeDeleted') === 'true',
      },
      sortBy,
      sortOrder,
      page,
      limit,
    }),
    { code: 'LIST_FAILED', message: 'Failed to list tasks' }
  );

  return c.json({
    success: true,
    data: result.tasks,
    meta: {
      total: result.total,
      page,
      limit,
    },
  });
});

// Map TaskGitHubLinkService errors to the API error shape.
function githubLinkError(error: unknown): AppError {
  if (error instanceof TaskGitHubLinkError) {
    return new AppError(error.status, error.code, error.message);
  }
  console.error('[GITHUB_ERROR]', error);
  return new AppError(500, 'GITHUB_ERROR', 'GitHub request failed');
}

// Create task
tasks.post(
  '/',
  zValidator('json', CreateTaskSchema.extend({ projectId: z.string().uuid() }), validationHook),
  async (c) => {
    const data = c.req.valid('json');
    const { role, user } = await requireProject(c, data.projectId, 'task:create');

    if (data.assigneeIds && data.assigneeIds.length > 0) {
      const onlySelf = data.assigneeIds.every((id) => id === user.id);
      if (!onlySelf && !hasPermission(role, 'task:assign')) {
        throw forbidden('Insufficient permissions to assign other users');
      }
    }

    // TaskService.create validates the state, labels and assignees.
    const created = fromTaskResult(await taskService.create({ ...data, createdBy: user.id }), {
      status: 400,
      code: 'CREATE_FAILED',
      message: 'Failed to create task',
    });

    // Optionally create a linked GitHub issue in the background (retried; the
    // board updates over SSE once the link exists).
    const githubQueued = Boolean(data.createOnGitHub && data.githubRepo);
    if (data.createOnGitHub && data.githubRepo) {
      taskGitHubLinkService.scheduleIssueCreation({
        taskId: created.id,
        projectId: data.projectId,
        owner: data.githubRepo.owner,
        repo: data.githubRepo.repo,
      });
    }

    return c.json(
      {
        success: true,
        data: created,
        github: githubQueued ? { queued: true } : null,
      },
      201
    );
  }
);

// Get task by ID
tasks.get('/:taskId', async (c) => {
  const { task } = await requireTask(c, c.req.param('taskId'), 'task:read', {
    includeDeleted: c.req.query('includeDeleted') === 'true',
  });
  const full = fromResult(await taskService.getById(task.id), {
    code: 'FETCH_FAILED',
    message: 'Failed to load task',
  });
  return c.json({ success: true, data: full });
});

// Update task
tasks.patch('/:taskId', zValidator('json', UpdateTaskSchema, validationHook), async (c) => {
  const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:update');
  const data = c.req.valid('json');

  // TaskService.update validates the state, parent, labels and assignees.
  const updated = fromTaskResult(
    await taskService.update(task.id, { ...data, updatedBy: user.id }),
    { status: 400, code: 'UPDATE_FAILED', message: 'Failed to update task' }
  );

  return c.json({ success: true, data: updated });
});

// Move task (change state and/or position)
tasks.post('/:taskId/move', zValidator('json', MoveTaskSchema, validationHook), async (c) => {
  const { task, project, user } = await requireTask(c, c.req.param('taskId'), 'task:update');
  const data = c.req.valid('json');

  // TaskService.move rejects a state from another project (no cross-project moves).
  const moved = fromTaskResult(
    await taskService.moveDetailed(task.id, { ...data, movedBy: user.id, project }),
    { status: 400, code: 'MOVE_FAILED', message: 'Failed to move task' },
    MOVE_VALIDATION_ERRORS
  );
  // meta.rekeyed: other tasks of the column got new keys; refetch the list.
  return c.json({ success: true, data: moved.task, meta: { rekeyed: moved.rekeyed } });
});

// Delete task (soft delete)
tasks.delete('/:taskId', async (c) => {
  const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:delete');

  fromResult(await taskService.delete(task.id, user.id), {
    status: 400,
    code: 'DELETE_FAILED',
    message: 'Failed to delete task',
  });

  return c.json({ success: true, data: null });
});

// Restore task
tasks.post('/:taskId/restore', async (c) => {
  const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:update', {
    includeDeleted: true,
  });

  const restored = fromResult(await taskService.restore(task.id, user.id), {
    status: 400,
    code: 'RESTORE_FAILED',
    message: 'Failed to restore task',
  });

  return c.json({ success: true, data: restored });
});

// === Assignees ===

// Add assignee
tasks.post(
  '/:taskId/assignees',
  zValidator('json', z.object({ userId: z.string().uuid() }), validationHook),
  async (c) => {
    const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:assign');
    const { userId } = c.req.valid('json');

    // TaskService.addAssignee only accepts workspace members who can see the
    // project; this also stops responses from embedding a foreign user's profile.
    fromTaskResult(
      await taskService.addAssignee(task.id, userId, user.id),
      { status: 400, code: 'ASSIGN_FAILED', message: 'Failed to assign task' },
      ADD_ASSIGNEE_ERRORS
    );

    return c.json({ success: true, data: null });
  }
);

// Remove assignee
tasks.delete('/:taskId/assignees/:userId', async (c) => {
  const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:assign');
  const userId = c.req.param('userId');
  if (!z.string().uuid().safeParse(userId).success) {
    throw badRequest('Invalid user id', 'INVALID_ASSIGNEE');
  }

  fromResult(await taskService.removeAssignee(task.id, userId, user.id), {
    status: 400,
    code: 'UNASSIGN_FAILED',
    message: 'Failed to unassign task',
  });

  return c.json({ success: true, data: null });
});

// === Labels ===

// Add label
tasks.post(
  '/:taskId/labels',
  zValidator('json', z.object({ labelId: z.string().uuid() }), validationHook),
  async (c) => {
    const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:update');
    const { labelId } = c.req.valid('json');

    // TaskService.addLabel rejects a label from another project.
    fromTaskResult(
      await taskService.addLabel(task.id, labelId, user.id),
      { status: 400, code: 'LABEL_FAILED', message: 'Failed to add label' },
      ADD_LABEL_ERRORS
    );

    return c.json({ success: true, data: null });
  }
);

// Remove label
tasks.delete('/:taskId/labels/:labelId', async (c) => {
  const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:update');
  const labelId = c.req.param('labelId');
  if (!z.string().uuid().safeParse(labelId).success) {
    throw badRequest('Invalid label id', 'INVALID_LABEL');
  }

  fromResult(await taskService.removeLabel(task.id, labelId, user.id), {
    status: 400,
    code: 'UNLABEL_FAILED',
    message: 'Failed to remove label',
  });

  return c.json({ success: true, data: null });
});

// === GitHub links ===

// Create a GitHub issue from an existing task
tasks.post(
  '/:taskId/github-issue',
  zValidator('json', GitHubRepoRefSchema, validationHook),
  async (c) => {
    const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:update');
    const { owner, repo } = c.req.valid('json');
    try {
      const issue = await taskGitHubLinkService.createIssueForTask({
        taskId: task.id,
        projectId: task.projectId,
        actorId: user.id,
        owner,
        repo,
      });
      return c.json({ success: true, data: issue }, 201);
    } catch (error) {
      throw githubLinkError(error);
    }
  }
);

// Link an existing GitHub issue to a task
tasks.post(
  '/:taskId/github-issue/link',
  zValidator('json', LinkTaskGitHubIssueSchema, validationHook),
  async (c) => {
    const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:update');
    const { owner, repo, issueNumber } = c.req.valid('json');
    try {
      const issue = await taskGitHubLinkService.linkIssue({
        taskId: task.id,
        projectId: task.projectId,
        actorId: user.id,
        owner,
        repo,
        issueNumber,
      });
      return c.json({ success: true, data: issue }, 201);
    } catch (error) {
      throw githubLinkError(error);
    }
  }
);

// Link an existing GitHub pull request to a task
tasks.post(
  '/:taskId/github-pr',
  zValidator('json', LinkTaskGitHubPrSchema, validationHook),
  async (c) => {
    const { task, user } = await requireTask(c, c.req.param('taskId'), 'task:update');
    const { owner, repo, prNumber } = c.req.valid('json');
    try {
      const linkResult = await taskGitHubLinkService.linkPr({
        taskId: task.id,
        projectId: task.projectId,
        actorId: user.id,
        owner,
        repo,
        prNumber,
      });
      return c.json({ success: true, data: linkResult }, 201);
    } catch (error) {
      throw githubLinkError(error);
    }
  }
);

export { tasks as taskRoutes };
