import { TASK_PRIORITIES } from '@flowtask/shared/constants';
import type { TaskCardTask } from './TaskCard';
import { sortColumnTasks } from '../board/ordering';
import { isTaskPriority } from '../../lib/priority';
import { stateCategoryLabel } from '../../lib/state-category';

export type GroupBy = 'state' | 'assignee' | 'project' | 'priority' | 'label' | 'none';

export interface TaskGroup {
  id: string;
  name: string;
  color: string | null;
  category?: string;
  projectId?: string;
  tasks: TaskCardTask[];
}

export interface AvailableState {
  id: string;
  name: string;
  color: string | null;
  category?: string;
  projectId?: string;
}

/**
 * Column order: by position (code-unit order, id tiebreak, as the server);
 * Done columns put the most recently completed first.
 */
export function sortTasksForColumn<
  T extends {
    id: string;
    position?: string;
    updatedAt?: string | null;
    completedAt?: string | null;
  },
>(tasks: T[], category?: string): T[] {
  return sortColumnTasks(tasks, category);
}

export const DONE_COLUMN_INITIAL_LIMIT = 20;
/** Cards rendered per column before a "Show more" button (no virtualiser installed). */
export const COLUMN_RENDER_LIMIT = 150;

const stateCategoryOrder: Record<string, number> = {
  backlog: 0,
  in_progress: 1,
  done: 2,
};

const categoryColors: Record<string, string> = {
  backlog: '#6b7280',
  in_progress: '#3b82f6',
  done: '#22c55e',
};

/**
 * Groups tasks by the specified field
 * @param availableStates - When groupBy is 'state', ensures all states appear even if empty
 * @param mergeStatesByCategory - When true, merge states by their category (backlog, in_progress, done)
 */
export function groupTasks(
  tasks: TaskCardTask[],
  groupBy: GroupBy,
  availableStates?: AvailableState[],
  mergeStatesByCategory?: boolean
): TaskGroup[] {
  if (groupBy === 'none') {
    return [
      {
        id: 'all',
        name: 'All Tasks',
        color: null,
        tasks,
      },
    ];
  }

  const groupMap = new Map<string, TaskGroup>();

  // For state grouping with availableStates, pre-populate to ensure empty columns appear
  if (groupBy === 'state' && availableStates) {
    if (mergeStatesByCategory) {
      // When merging by category, pre-populate by category names (matching getGroupInfo logic)
      const categories = new Set(availableStates.map((s) => s.category || 'backlog'));
      for (const category of categories) {
        groupMap.set(category, {
          id: category,
          name: stateCategoryLabel(category),
          color: categoryColors[category] || '#6b7280',
          category,
          tasks: [],
        });
      }
    } else {
      // Pre-populate individual states
      for (const state of availableStates) {
        groupMap.set(state.id, {
          id: state.id,
          name: state.name,
          color: state.color,
          category: state.category,
          tasks: [],
        });
      }
    }
  }

  for (const task of tasks) {
    const groupInfos = getGroupInfo(task, groupBy, mergeStatesByCategory);

    for (const { id, name, color, category } of groupInfos) {
      if (!groupMap.has(id)) {
        groupMap.set(id, { id, name, color, category, tasks: [] });
      }
      groupMap.get(id)!.tasks.push(task);
    }
  }

  // Sort groups based on groupBy type
  const groups = Array.from(groupMap.values());
  return sortGroups(groups, groupBy, availableStates, mergeStatesByCategory);
}

/**
 * Gets group information for a task based on groupBy field
 * Returns an array because a task can belong to multiple groups (e.g., multiple assignees)
 */
function getGroupInfo(
  task: TaskCardTask,
  groupBy: GroupBy,
  mergeStatesByCategory?: boolean
): { id: string; name: string; color: string | null; category?: string }[] {
  switch (groupBy) {
    case 'state':
      if (!task.state) {
        return [{ id: 'no-state', name: 'No Status', color: '#6b7280', category: undefined }];
      }
      // When merging by category, use category as the group ID
      if (mergeStatesByCategory) {
        const category = task.state.category || 'backlog';
        return [
          {
            id: category,
            name: stateCategoryLabel(category),
            color: categoryColors[category] || '#6b7280',
            category,
          },
        ];
      }
      return [
        {
          id: task.state.id,
          name: task.state.name,
          color: task.state.color,
          category: task.state.category,
        },
      ];

    case 'assignee':
      if (task.assignees.length === 0) {
        return [{ id: 'unassigned', name: 'Unassigned', color: '#6b7280' }];
      }
      return task.assignees.map((a) => ({
        id: a.id,
        name: a.name || a.email,
        color: null,
      }));

    case 'project':
      return [{ id: task.project.id, name: task.project.name, color: null }];

    case 'priority': {
      const priority = task.priority && isTaskPriority(task.priority) ? task.priority : 'none';
      const { label, color } = TASK_PRIORITIES[priority];
      return [{ id: priority, name: label, color }];
    }

    case 'label':
      if (task.labels.length === 0) {
        return [{ id: 'no-label', name: 'No Label', color: '#6b7280' }];
      }
      return task.labels.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
      }));

    default:
      return [{ id: 'all', name: 'All Tasks', color: null }];
  }
}

export function taskMatchesGroup(
  task: TaskCardTask,
  groupBy: GroupBy,
  groupId: string,
  mergeStatesByCategory?: boolean
): boolean {
  return getGroupInfo(task, groupBy, mergeStatesByCategory).some((group) => group.id === groupId);
}

/**
 * Sorts groups based on the groupBy type
 */
function sortGroups(
  groups: TaskGroup[],
  groupBy: GroupBy,
  availableStates?: AvailableState[],
  mergeStatesByCategory?: boolean
): TaskGroup[] {
  switch (groupBy) {
    case 'priority':
      return groups.sort((a, b) => {
        const order = (id: string) => (isTaskPriority(id) ? TASK_PRIORITIES[id].order : 999);
        return order(a.id) - order(b.id);
      });

    case 'state':
      // When merging by category, sort by category order
      if (mergeStatesByCategory) {
        return groups.sort((a, b) => {
          const aOrder = stateCategoryOrder[a.id] ?? 999;
          const bOrder = stateCategoryOrder[b.id] ?? 999;
          return aOrder - bOrder;
        });
      }
      // Sort states according to availableStates order if provided
      if (availableStates) {
        const stateOrder = new Map(availableStates.map((s, i) => [s.id, i]));
        return groups.sort((a, b) => {
          const aOrder = stateOrder.get(a.id) ?? 999;
          const bOrder = stateOrder.get(b.id) ?? 999;
          return aOrder - bOrder;
        });
      }
      // Sort by category when no availableStates (e.g., in smart views)
      return groups.sort((a, b) => {
        const aOrder = stateCategoryOrder[a.category || ''] ?? 999;
        const bOrder = stateCategoryOrder[b.category || ''] ?? 999;
        if (aOrder !== bOrder) return aOrder - bOrder;
        return a.name.localeCompare(b.name);
      });

    case 'assignee':
    case 'project':
    case 'label':
      // Sort alphabetically, but put "unassigned" / "no label" at the end
      return groups.sort((a, b) => {
        const aIsSpecial = a.id === 'unassigned' || a.id === 'no-label' || a.id === 'no-state';
        const bIsSpecial = b.id === 'unassigned' || b.id === 'no-label' || b.id === 'no-state';
        if (aIsSpecial && !bIsSpecial) return 1;
        if (!aIsSpecial && bIsSpecial) return -1;
        return a.name.localeCompare(b.name);
      });

    default:
      return groups;
  }
}

/**
 * Gets a display-friendly label for a groupBy value
 */
export function getGroupByLabel(groupBy: GroupBy): string {
  switch (groupBy) {
    case 'state':
      return 'Status';
    case 'assignee':
      return 'Assignee';
    case 'project':
      return 'Project';
    case 'priority':
      return 'Priority';
    case 'label':
      return 'Label';
    case 'none':
      return 'None';
  }
}
