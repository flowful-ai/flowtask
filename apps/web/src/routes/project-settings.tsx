import { useState } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Settings2,
  Layers,
  Tag,
  AlertTriangle,
  ShieldX,
  Lock,
  MessageSquare,
} from 'lucide-react';
import { useProject, useProjectPermissions } from '../hooks/queries';
import {
  Button,
  Card,
  ErrorState,
  GitHubIcon,
  NavItem,
  PageHeader,
  PageSpinner,
} from '../components/ui';
import { GeneralSettings } from '../components/project-settings/GeneralSettings';
import { TaskStatesSettings } from '../components/project-settings/TaskStatesSettings';
import { LabelsSettings } from '../components/project-settings/LabelsSettings';
import { AccessSettings } from '../components/project-settings/AccessSettings';
import { GitHubSettings } from '../components/project-settings/GitHubSettings';
import { SlackSettings } from '../components/project-settings/SlackSettings';
import { DangerZone } from '../components/project-settings/DangerZone';

type SettingsSection = 'general' | 'states' | 'labels' | 'access' | 'github' | 'slack' | 'danger';

const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  'general',
  'states',
  'labels',
  'access',
  'github',
  'slack',
  'danger',
];

function isSettingsSection(value: string | null): value is SettingsSection {
  return value !== null && (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

export function ProjectSettingsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  // ?section= deep-links a tab (the GitHub/Slack install callbacks land on theirs).
  const [searchParams] = useSearchParams();
  // Error redirects from the install callbacks may omit ?section=.
  const requestedSection =
    searchParams.get('section') ??
    (searchParams.has('slack_error')
      ? 'slack'
      : searchParams.has('github_error')
        ? 'github'
        : null);
  const [activeSection, setActiveSection] = useState<SettingsSection>(
    isSettingsSection(requestedSection) ? requestedSection : 'general'
  );

  const {
    data: project,
    isLoading: projectLoading,
    error: projectError,
    refetch: refetchProject,
  } = useProject(projectId);
  const { data: permissions, isLoading: permissionsLoading } = useProjectPermissions(projectId);

  const navigation = [
    { id: 'general' as const, name: 'General', icon: Settings2 },
    { id: 'states' as const, name: 'Task States', icon: Layers },
    { id: 'labels' as const, name: 'Labels', icon: Tag },
    { id: 'access' as const, name: 'Access', icon: Lock },
    { id: 'github' as const, name: 'GitHub', icon: GitHubIcon },
    { id: 'slack' as const, name: 'Slack', icon: MessageSquare },
    { id: 'danger' as const, name: 'Danger Zone', icon: AlertTriangle },
  ];

  if (projectLoading || permissionsLoading) {
    return <PageSpinner label="Loading project settings" />;
  }

  if (!project) {
    return (
      <ErrorState
        error={projectError}
        resource="project"
        onRetry={() => void refetchProject()}
        notFoundAction={
          <Button asChild variant="secondary">
            <Link to="/projects">Back to projects</Link>
          </Button>
        }
      />
    );
  }

  if (!permissions?.canEdit) {
    return (
      <div className="max-w-lg mx-auto text-center py-12">
        <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <ShieldX aria-hidden className="w-8 h-8 text-red-600" />
        </div>
        <h2 className="text-xl font-semibold text-neutral-900 mb-2">Access Denied</h2>
        <p className="text-neutral-600 mb-6">
          You don't have permission to access the settings for this project. Contact a workspace
          admin if you need access.
        </p>
        <Button asChild leadingIcon={<ArrowLeft />}>
          <Link to={`/project/${projectId}`}>Back to Project</Link>
        </Button>
      </div>
    );
  }

  const renderContent = () => {
    switch (activeSection) {
      case 'general':
        return <GeneralSettings project={project} />;
      case 'states':
        return <TaskStatesSettings projectId={project.id} states={project.taskStates} />;
      case 'labels':
        return <LabelsSettings projectId={project.id} labels={project.labels} />;
      case 'access':
        return (
          <AccessSettings
            projectId={project.id}
            workspaceId={project.workspaceId}
            currentAccess={project.access || 'all'}
          />
        );
      case 'github':
        return <GitHubSettings projectId={project.id} />;
      case 'slack':
        return <SlackSettings projectId={project.id} />;
      case 'danger':
        return permissions?.canDelete ? (
          <DangerZone project={project} onDeleted={() => navigate('/projects')} />
        ) : (
          <Card>
            <p className="text-neutral-600">You don't have permission to delete this project.</p>
          </Card>
        );
      default:
        return null;
    }
  };

  return (
    <div className="max-w-4xl mx-auto">
      <PageHeader
        back={{ to: `/project/${projectId}`, label: 'Back to project' }}
        title={`${project.name} Settings`}
        description="Manage your project settings, task states, and labels"
      />

      <div className="flex flex-col md:flex-row gap-6">
        {/* Navigation */}
        <nav aria-label="Project settings" className="w-full md:w-48 space-y-1">
          {navigation.map((item) => {
            const Icon = item.icon;
            return (
              <NavItem
                key={item.id}
                active={activeSection === item.id}
                tone={item.id === 'danger' ? 'danger' : 'default'}
                icon={<Icon />}
                onClick={() => setActiveSection(item.id)}
              >
                {item.name}
              </NavItem>
            );
          })}
        </nav>

        {/* Content */}
        <div className="flex-1">{renderContent()}</div>
      </div>
    </div>
  );
}
