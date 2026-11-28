/** Task state categories (what a board column means) and their display names. */
import type { TaskStateCategory } from '@flowtask/shared';

const STATE_CATEGORY_LABELS: Record<TaskStateCategory, string> = {
  backlog: 'Backlog',
  in_progress: 'In Progress',
  done: 'Done',
};

export function isStateCategory(value: string): value is TaskStateCategory {
  return Object.hasOwn(STATE_CATEGORY_LABELS, value);
}

/** Every category, in board order. */
export const STATE_CATEGORIES: readonly TaskStateCategory[] =
  Object.keys(STATE_CATEGORY_LABELS).filter(isStateCategory);

/** "In Progress" for in_progress; an unknown category is shown as is. */
export function stateCategoryLabel(category: string): string {
  return isStateCategory(category) ? STATE_CATEGORY_LABELS[category] : category;
}
