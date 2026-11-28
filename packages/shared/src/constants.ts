/**
 * Application-wide constants.
 */
import type { TaskPriority } from './types/task.js';

// Task priorities with display metadata, in display order
export const TASK_PRIORITIES = {
  urgent: { label: 'Urgent', color: '#dc2626', order: 0 },
  high: { label: 'High', color: '#ea580c', order: 1 },
  medium: { label: 'Medium', color: '#ca8a04', order: 2 },
  low: { label: 'Low', color: '#16a34a', order: 3 },
  none: { label: 'No priority', color: '#6b7280', order: 4 },
} as const satisfies Record<TaskPriority, { label: string; color: string; order: number }>;

// Default task states for new projects
export const DEFAULT_TASK_STATES = [
  { name: 'Backlog', category: 'backlog', color: '#6b7280' },
  { name: 'Todo', category: 'backlog', color: '#8b5cf6' },
  { name: 'In Progress', category: 'in_progress', color: '#3b82f6' },
  { name: 'In Review', category: 'in_progress', color: '#f59e0b' },
  { name: 'Done', category: 'done', color: '#22c55e' },
  { name: 'Cancelled', category: 'done', color: '#ef4444' },
] as const;

// Real-time events (SSE)
export const REALTIME_EVENTS = {
  TASK_CREATED: 'task:created',
  TASK_UPDATED: 'task:updated',
  TASK_DELETED: 'task:deleted',
  TASK_MOVED: 'task:moved',
  /** Positions in a column were rewritten: refetch that column. */
  TASKS_REKEYED: 'tasks:rekeyed',
  /** User-targeted (publishUserEvent): a new inbox notification. */
  NOTIFICATION_CREATED: 'notification:created',
  COMMENT_CREATED: 'comment:created',
  COMMENT_UPDATED: 'comment:updated',
  COMMENT_DELETED: 'comment:deleted',
  PROJECT_UPDATED: 'project:updated',
  MEMBER_JOINED: 'member:joined',
  MEMBER_LEFT: 'member:left',
} as const;
