import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderKanban,
  Plus,
  CheckCircle,
  Clock,
  AlertCircle,
  ArrowRight,
  Sparkles,
  History,
  MessageSquare,
  ArrowRightLeft,
  UserPlus,
  UserMinus,
  Tag,
  Trash2,
  RotateCcw,
  CircleDot,
  type LucideIcon,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../stores/auth';
import { tasksApi } from '../api/tasks';
import { queryKeys } from '../api/queryKeys';
import type { TaskDto, WorkspaceActivityItemDto as WorkspaceActivityItem } from '../api/types';
import { Button, Card, EmptyState, ErrorState } from '../components/ui';
import { useCurrentWorkspace, useProjects, useWorkspaceActivity } from '../hooks/queries';
import { longRelativeTime } from '../lib/time';
import clsx from 'clsx';

type DashboardTask = Pick<TaskDto, 'id' | 'dueDate' | 'state'>;

const ACTIVITY_PAGE_SIZE = 20;

interface ActivityPresentation {
  icon: LucideIcon;
  iconClass: string;
  bgClass: string;
  label: string;
}

const ACTIVITY_PRESENTATION: Record<WorkspaceActivityItem['eventType'], ActivityPresentation> = {
  created: {
    icon: Plus,
    iconClass: 'text-emerald-600',
    bgClass: 'bg-emerald-100',
    label: 'created this task',
  },
  updated: {
    icon: Sparkles,
    iconClass: 'text-blue-600',
    bgClass: 'bg-blue-100',
    label: 'updated this task',
  },
  moved: {
    icon: ArrowRightLeft,
    iconClass: 'text-indigo-600',
    bgClass: 'bg-indigo-100',
    label: 'moved this task',
  },
  assigned: {
    icon: UserPlus,
    iconClass: 'text-cyan-600',
    bgClass: 'bg-cyan-100',
    label: 'assigned someone',
  },
  unassigned: {
    icon: UserMinus,
    iconClass: 'text-slate-600',
    bgClass: 'bg-slate-200',
    label: 'removed an assignee',
  },
  labeled: {
    icon: Tag,
    iconClass: 'text-amber-600',
    bgClass: 'bg-amber-100',
    label: 'added a label',
  },
  unlabeled: {
    icon: Tag,
    iconClass: 'text-neutral-600',
    bgClass: 'bg-neutral-200',
    label: 'removed a label',
  },
  commented: {
    icon: MessageSquare,
    iconClass: 'text-fuchsia-600',
    bgClass: 'bg-fuchsia-100',
    label: 'commented',
  },
  deleted: {
    icon: Trash2,
    iconClass: 'text-red-600',
    bgClass: 'bg-red-100',
    label: 'deleted this task',
  },
  restored: {
    icon: RotateCcw,
    iconClass: 'text-green-700',
    bgClass: 'bg-green-100',
    label: 'restored this task',
  },
};

/** For event types this build does not know yet. */
const FALLBACK_PRESENTATION: ActivityPresentation = {
  icon: CircleDot,
  iconClass: 'text-neutral-600',
  bgClass: 'bg-neutral-200',
  label: 'changed this task',
};

function getActivityPresentation(
  eventType: WorkspaceActivityItem['eventType']
): ActivityPresentation {
  return ACTIVITY_PRESENTATION[eventType] ?? FALLBACK_PRESENTATION;
}

function activityText(item: WorkspaceActivityItem): string {
  const actorName = item.actor?.name || item.actor?.email || 'Someone';
  const attributedActor = item.agent ? `${actorName} (by Agent ${item.agent.name})` : actorName;
  const presentation = getActivityPresentation(item.eventType);
  if (item.eventType === 'updated' && item.fieldName) {
    return `${attributedActor} updated ${item.fieldName}`;
  }
  return `${attributedActor} ${presentation.label}`;
}

interface StatCardProps {
  /** Gradient and entrance-stagger classes. */
  className: string;
  label: string;
  value: number;
  loading: boolean;
  error: boolean;
  icon: ReactNode;
  iconBgClass: string;
  footerClass: string;
  footerIcon?: ReactNode;
  /** Footer text when `value` is above zero. */
  activeText: string;
  emptyText: string;
}

function StatCard({
  className,
  label,
  value,
  loading,
  error,
  icon,
  iconBgClass,
  footerClass,
  footerIcon,
  activeText,
  emptyText,
}: StatCardProps) {
  return (
    <div className={clsx('card card-hover p-6 opacity-0 animate-slide-up', className)}>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-neutral-600">{label}</p>
          <p className="text-3xl font-display font-bold text-neutral-900 mt-1">
            {loading ? '...' : value}
          </p>
        </div>
        <div
          className={clsx('w-12 h-12 rounded-2xl flex items-center justify-center', iconBgClass)}
        >
          {icon}
        </div>
      </div>
      <div className={clsx('mt-4 flex items-center text-sm', footerClass)}>
        {footerIcon}
        <span>{error ? "Couldn't load task stats" : value > 0 ? activeText : emptyText}</span>
      </div>
    </div>
  );
}

async function fetchProjectTasks(projectId: string): Promise<DashboardTask[]> {
  const limit = 100;
  let page = 1;
  let total = 0;
  const allTasks: DashboardTask[] = [];

  do {
    const response = await tasksApi.listPage(projectId, page, {}, limit);
    allTasks.push(...response.data);
    total = response.meta?.total ?? 0;
    page += 1;
    if (response.data.length === 0) break;
  } while (allTasks.length < total);

  return allTasks;
}

export function DashboardPage() {
  const { workspace: currentWorkspace, workspaceId } = useCurrentWorkspace();
  const { data: projects = [] } = useProjects(workspaceId);
  const user = useAuthStore((s) => s.user);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  };

  const firstName = user?.name?.split(' ')[0] || user?.email?.split('@')[0] || 'there';
  const projectIds = projects.map((project) => project.id);

  const {
    data: taskStats,
    isLoading: statsLoading,
    isError: statsError,
  } = useQuery({
    queryKey: queryKeys.workspaces.taskStats(workspaceId ?? '', projectIds),
    queryFn: async () => {
      if (!currentWorkspace || projects.length === 0) {
        return { completed: 0, inProgress: 0, overdue: 0 };
      }

      const projectTasks = await Promise.all(
        projects.map((project) => fetchProjectTasks(project.id))
      );
      const allTasks = projectTasks.flat();
      const now = Date.now();

      return allTasks.reduce(
        (acc, task) => {
          const isDone = task.state?.category === 'done';

          if (isDone) {
            acc.completed += 1;
          }

          if (task.state?.category === 'in_progress') {
            acc.inProgress += 1;
          }

          if (!isDone && task.dueDate && new Date(task.dueDate).getTime() < now) {
            acc.overdue += 1;
          }

          return acc;
        },
        { completed: 0, inProgress: 0, overdue: 0 }
      );
    },
    enabled: !!currentWorkspace,
    staleTime: 30_000,
  });

  const {
    data: activityPages,
    isLoading: activityLoading,
    isError: activityError,
    error: activityQueryError,
    refetch: refetchActivity,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useWorkspaceActivity(workspaceId, ACTIVITY_PAGE_SIZE);

  const activities = activityPages?.pages.flatMap((page) => page.data) ?? [];

  return (
    <div className="max-w-6xl mx-auto space-y-10">
      {/* Welcome Header */}
      <header className="opacity-0 animate-fade-in">
        <p className="text-sm font-medium text-neutral-500 mb-1">{getGreeting()}</p>
        <h1 className="text-4xl font-display font-bold text-neutral-900 tracking-tight">
          {firstName}
        </h1>
        <p className="text-neutral-500 mt-2">
          {currentWorkspace
            ? `Here's what's happening in ${currentWorkspace.name}`
            : 'Welcome to FlowTask'}
        </p>
      </header>

      {/* Quick stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <StatCard
          className="stat-gradient-green stagger-1"
          label="Completed"
          value={taskStats?.completed ?? 0}
          loading={statsLoading}
          error={statsError}
          icon={<CheckCircle className="w-6 h-6 text-emerald-600" />}
          iconBgClass="bg-emerald-100"
          footerClass="text-emerald-600"
          footerIcon={<Sparkles className="w-4 h-4 mr-1" />}
          activeText="Tasks in done states"
          emptyText="No completed tasks yet"
        />
        <StatCard
          className="stat-gradient-blue stagger-2"
          label="In Progress"
          value={taskStats?.inProgress ?? 0}
          loading={statsLoading}
          error={statsError}
          icon={<Clock className="w-6 h-6 text-blue-600" />}
          iconBgClass="bg-blue-100"
          footerClass="text-blue-600"
          activeText="Tasks actively being worked on"
          emptyText="No active tasks"
        />
        <StatCard
          className="stat-gradient-red stagger-3"
          label="Overdue"
          value={taskStats?.overdue ?? 0}
          loading={statsLoading}
          error={statsError}
          icon={<AlertCircle className="w-6 h-6 text-red-600" />}
          iconBgClass="bg-red-100"
          footerClass="text-neutral-500"
          activeText="Requires attention"
          emptyText="Nothing overdue"
        />
      </div>

      {/* Projects Section */}
      <div className="opacity-0 animate-fade-in stagger-4">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-display font-semibold text-neutral-900">Projects</h2>
          {currentWorkspace && (
            <Button asChild leadingIcon={<Plus />}>
              <Link to="/projects/new">New Project</Link>
            </Button>
          )}
        </div>

        {!currentWorkspace ? (
          <ProjectsEmpty
            title="No workspace selected"
            body="Create or join a workspace to start organizing your projects and tasks"
            to="/settings/workspaces/new"
            action="Create Workspace"
          />
        ) : projects.length === 0 ? (
          <ProjectsEmpty
            title="No projects yet"
            body="Create your first project to start organizing and tracking tasks"
            to="/projects/new"
            action="Create Project"
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {projects.map((project, index) => (
              <Link
                key={project.id}
                to={`/project/${project.id}`}
                className={clsx(
                  'card card-hover p-6 group opacity-0 animate-slide-up',
                  `stagger-${Math.min(index + 1, 6)}`
                )}
              >
                <div className="flex items-start justify-between mb-4">
                  <span className="text-xs font-semibold text-neutral-500 bg-neutral-100 px-2.5 py-1 rounded-lg">
                    {project.identifier}
                  </span>
                  <ArrowRight className="w-5 h-5 text-neutral-400 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200" />
                </div>
                <h3 className="text-lg font-display font-semibold text-neutral-900 mb-1 group-hover:text-primary-600 transition-colors">
                  {project.name}
                </h3>
                {project.description && (
                  <p className="text-sm text-neutral-500 line-clamp-2 mb-4">
                    {project.description}
                  </p>
                )}
                <div className="flex items-center pt-4 border-t border-neutral-100">
                  <div className="flex -space-x-2">
                    <div className="w-7 h-7 rounded-full bg-linear-to-br from-primary-400 to-primary-500 ring-2 ring-white flex items-center justify-center">
                      <span className="text-[10px] font-semibold text-white">
                        {user?.name?.[0] || user?.email?.[0]?.toUpperCase() || '?'}
                      </span>
                    </div>
                  </div>
                  <span className="ml-auto text-sm text-neutral-500">
                    {project.taskCount ?? 0} {project.taskCount === 1 ? 'task' : 'tasks'}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Activity Section */}
      <div className="opacity-0 animate-fade-in stagger-5">
        <div className="card overflow-hidden bg-linear-to-b from-white to-neutral-50/70">
          <div className="px-6 py-5 border-b border-neutral-200/80 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-neutral-100 flex items-center justify-center">
                <History className="w-5 h-5 text-neutral-700" />
              </div>
              <div>
                <h2 className="text-xl font-display font-semibold text-neutral-900">
                  Recent activity
                </h2>
                <p className="text-sm text-neutral-500">Latest actions across this workspace</p>
              </div>
            </div>
          </div>

          {!currentWorkspace ? (
            <div className="px-6 py-10 text-sm text-neutral-500">
              Select a workspace to view activity.
            </div>
          ) : activityLoading ? (
            <div className="divide-y divide-neutral-200/70">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="px-6 py-4 animate-pulse">
                  <div className="h-4 bg-neutral-200 rounded-sm w-3/4 mb-2" />
                  <div className="h-3 bg-neutral-100 rounded-sm w-1/3" />
                </div>
              ))}
            </div>
          ) : activityError ? (
            <ErrorState
              error={activityQueryError}
              resource="activity feed"
              onRetry={() => void refetchActivity()}
              className="py-10"
            />
          ) : activities.length === 0 ? (
            <EmptyState
              compact
              icon={<History />}
              title="No activity yet"
              body="Changes to tasks in this workspace show up here."
            />
          ) : (
            <>
              <div className="divide-y divide-neutral-200/70">
                {activities.map((activity) => {
                  const presentation = getActivityPresentation(activity.eventType);
                  const Icon = presentation.icon;
                  return (
                    <Link
                      key={activity.id}
                      to={`/task/${activity.task.id}`}
                      className="px-6 py-4 flex items-start gap-3 hover:bg-white/80 transition-colors"
                    >
                      <div
                        className={clsx(
                          'w-9 h-9 rounded-xl flex items-center justify-center shrink-0',
                          presentation.bgClass
                        )}
                      >
                        <Icon aria-hidden className={clsx('w-4 h-4', presentation.iconClass)} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-neutral-700">
                          <span className="font-medium text-neutral-900">
                            {activityText(activity)}
                          </span>{' '}
                          <span className="text-neutral-600">on</span>{' '}
                          <span className="font-medium text-neutral-900">
                            {activity.task.title}
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-neutral-500">
                          <span className="font-semibold text-neutral-600">
                            {activity.task.project.identifier}-{activity.task.sequenceNumber}
                          </span>
                          <span className="mx-1.5">•</span>
                          <span>{activity.task.project.name}</span>
                          <span className="mx-1.5">•</span>
                          <span>{longRelativeTime(activity.createdAt)}</span>
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>

              {hasNextPage && (
                <div className="px-6 py-5 border-t border-neutral-200/80 text-center">
                  <Button
                    variant="secondary"
                    onClick={() => void fetchNextPage()}
                    disabled={isFetchingNextPage}
                  >
                    {isFetchingNextPage ? 'Loading...' : 'Load more'}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Empty projects panel (no workspace / no projects) with one call to action. */
function ProjectsEmpty({
  title,
  body,
  to,
  action,
}: {
  title: string;
  body: string;
  to: string;
  action: string;
}) {
  return (
    <Card padding="none" className="p-16 text-center opacity-0 animate-scale-in stagger-5">
      <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-neutral-100 flex items-center justify-center">
        <FolderKanban className="w-8 h-8 text-neutral-400" />
      </div>
      <h3 className="text-xl font-display font-semibold text-neutral-900 mb-2">{title}</h3>
      <p className="text-neutral-500 mb-8 max-w-sm mx-auto">{body}</p>
      <Button asChild leadingIcon={<Plus />}>
        <Link to={to}>{action}</Link>
      </Button>
    </Card>
  );
}
