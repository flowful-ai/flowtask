import { getDatabase } from '../../db/index.js';
import {
  CommentService,
  ProjectService,
  SmartViewService,
  TaskRelationService,
  TaskService,
} from '../../domain/index.js';
import { TaskGitHubLinkService } from '../task-github-link-service.js';
import type { ToolContext } from '../../lib/mcp/tool-context.js';
import type { JsonRecord } from '../../lib/mcp/json-schema-zod.js';
import type { ToolOutput } from '../../lib/mcp/response-shaping.js';

/** Services the tool handlers use, narrowed so tests can pass fakes. */
export interface ToolServices {
  tasks: Pick<
    TaskService,
    'create' | 'getById' | 'update' | 'move' | 'delete' | 'list' | 'addAssignee' | 'removeAssignee'
  >;
  relations: Pick<TaskRelationService, 'list' | 'add' | 'remove'>;
  projects: Pick<ProjectService, 'createLabel'>;
  comments: Pick<CommentService, 'create' | 'list'>;
  smartViews: Pick<SmartViewService, 'create' | 'getById' | 'list'>;
  githubLinks: Pick<TaskGitHubLinkService, 'linkPr'>;
}

export type ToolHandler = (
  args: JsonRecord,
  ctx: ToolContext,
  services: ToolServices
) => Promise<ToolOutput>;

let defaultServices: ToolServices | null = null;

export function getDefaultToolServices(): ToolServices {
  if (!defaultServices) {
    const db = getDatabase();
    defaultServices = {
      tasks: new TaskService(db),
      relations: new TaskRelationService(db),
      projects: new ProjectService(db),
      comments: new CommentService(db),
      smartViews: new SmartViewService(db),
      githubLinks: new TaskGitHubLinkService(db),
    };
  }
  return defaultServices;
}
