/**
 * Priority display metadata for the whole SPA, derived from TASK_PRIORITIES.
 * It comes from the zod-free `@flowtask/shared/constants` entry so the eager
 * bundle does not pull in zod.
 */
import type { TaskPriority } from '@flowtask/shared';
import { TASK_PRIORITIES } from '@flowtask/shared/constants';

export function isTaskPriority(value: string): value is TaskPriority {
  return Object.hasOwn(TASK_PRIORITIES, value);
}

/** A known priority other than "none" (the ones the board shows an icon for). */
export function hasPriority(
  priority: string | null | undefined
): priority is Exclude<TaskPriority, 'none'> {
  return priority != null && priority !== 'none' && isTaskPriority(priority);
}

/** "Urgent" … "No priority"; a missing or unknown value reads as "No priority". */
export function priorityLabel(priority: string | null | undefined): string {
  return TASK_PRIORITIES[priority && isTaskPriority(priority) ? priority : 'none'].label;
}

/** Every priority, most urgent first (TASK_PRIORITIES is declared in that order). */
export const PRIORITY_OPTIONS: readonly { value: TaskPriority; label: string; color: string }[] =
  Object.keys(TASK_PRIORITIES)
    .filter(isTaskPriority)
    .map((value) => ({
      value,
      label: TASK_PRIORITIES[value].label,
      color: TASK_PRIORITIES[value].color,
    }));
