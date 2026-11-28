import { ok, FilterGroupSchema, type FilterGroup } from '@flowtask/shared';
import type { TaskService } from '../task/service.js';
import { FilterEngine } from './filter-engine.js';

export const VALID_TASK_SORT_BY = [
  'position',
  'created_at',
  'updated_at',
  'due_date',
  'priority',
  'sequence_number',
] as const;
export const VALID_TASK_SORT_ORDER = ['asc', 'desc'] as const;

type TaskSortBy = (typeof VALID_TASK_SORT_BY)[number];
type TaskSortOrder = (typeof VALID_TASK_SORT_ORDER)[number];

function resolveTaskSortBy(value: string | null): TaskSortBy {
  return VALID_TASK_SORT_BY.find((field) => field === value) ?? 'position';
}

function resolveTaskSortOrder(value: string | null): TaskSortOrder {
  return VALID_TASK_SORT_ORDER.find((order) => order === value) ?? 'asc';
}

/** Smart-view execution pages are capped at this many tasks. */
export const SMART_VIEW_MAX_LIMIT = 100;

interface ExecuteSmartViewTaskListOptions {
  /** IANA timezone for date templates (see readTimezoneHeader). Defaults to UTC. */
  timezone?: string;
  view: {
    workspaceId: string;
    filters: unknown;
    sortBy: string | null;
    sortOrder: string | null;
  };
  taskService: Pick<TaskService, 'list'>;
  /**
   * Projects whose tasks may be returned: the viewer's accessible, non-archived
   * projects in the view's workspace (see AuthorizationService). Never derive
   * this from the workspace alone, or restricted projects leak.
   */
  projectIds: readonly string[];
  filterContextUserId: string;
  page: number;
  limit: number;
}

export function isFilterGroupValue(value: unknown): value is FilterGroup {
  return FilterGroupSchema.safeParse(value).success;
}

/**
 * One page of a smart view's tasks, sorted as the view says. A stored filter
 * that is not a valid filter group is ignored (every accessible task matches).
 */
export async function executeSmartViewTaskList({
  view,
  taskService,
  projectIds,
  filterContextUserId,
  page,
  limit,
  timezone,
}: ExecuteSmartViewTaskListOptions): ReturnType<TaskService['list']> {
  const viewFilters = isFilterGroupValue(view.filters) ? view.filters : undefined;
  const filterContext = FilterEngine.createContext(filterContextUserId, { timezone });
  const filterSql = viewFilters?.conditions?.length
    ? FilterEngine.buildWhereClause(viewFilters, filterContext)
    : null;

  const requiredJoins = viewFilters?.conditions?.length
    ? FilterEngine.getRequiredJoins(viewFilters)
    : new Set<'task_states' | 'task_assignees' | 'task_labels'>();

  // No accessible projects means no tasks. Short-circuit to skip the count
  // + select round-trips. (TaskService.list also treats an empty projectIds
  // array as "match nothing", so this is an optimization, not the only guard.)
  if (projectIds.length === 0) {
    return ok({ tasks: [], total: 0 });
  }

  return taskService.list({
    filters: { projectIds: [...projectIds] },
    filterSql,
    requiredJoins,
    sortBy: resolveTaskSortBy(view.sortBy),
    sortOrder: resolveTaskSortOrder(view.sortOrder),
    page: Math.max(1, page),
    limit: Math.min(Math.max(1, limit), SMART_VIEW_MAX_LIMIT),
  });
}
