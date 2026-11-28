import { useMemo } from 'react';
import { Plus, Filter } from 'lucide-react';
import type { FilterGroup, FilterCondition } from '@flowtask/shared';
import { useProjects, useWorkspace } from '../../../hooks/queries';
import { stateCategoryLabel } from '../../../lib/state-category';
import { Button, Panel } from '../../ui';
import { FilterConditionRow } from './FilterConditionRow';
import { FILTER_FIELDS, OPERATORS_BY_TYPE } from './constants';

interface FilterBuilderProps {
  value: FilterGroup;
  onChange: (filters: FilterGroup) => void;
  workspaceId: string;
}

export function FilterBuilder({ value, onChange, workspaceId }: FilterBuilderProps) {
  const { data: workspaceDetail } = useWorkspace(workspaceId);
  // Projects carry their task states and labels.
  const { data: projectsData } = useProjects(workspaceId);

  // Aggregate labels and state categories from all projects
  const { labels, stateCategories, projects } = useMemo(() => {
    const labelsMap = new Map<string, { id: string; name: string; color: string | null }>();
    const categoriesSet = new Set<string>();
    const projects: { id: string; name: string }[] = [];

    for (const project of projectsData || []) {
      projects.push({ id: project.id, name: project.name });
      // Aggregate labels
      for (const label of project.labels || []) {
        labelsMap.set(label.id, label);
      }
      // Aggregate unique state categories
      for (const state of project.taskStates || []) {
        categoriesSet.add(state.category);
      }
    }

    const stateCategories = Array.from(categoriesSet).map((cat) => ({
      value: cat,
      label: stateCategoryLabel(cat),
    }));

    return {
      labels: Array.from(labelsMap.values()),
      stateCategories,
      projects,
    };
  }, [projectsData]);

  const workspaceMembers = workspaceDetail?.members || [];

  // Only work with simple conditions (not nested groups for now)
  const conditions = value.conditions.filter((c): c is FilterCondition => 'field' in c);

  const handleOperatorToggle = () => {
    onChange({
      ...value,
      operator: value.operator === 'AND' ? 'OR' : 'AND',
    });
  };

  const handleAddCondition = () => {
    const defaultField = Object.keys(FILTER_FIELDS)[0];
    const defaultFieldType = FILTER_FIELDS[defaultField].type;
    const defaultOp = OPERATORS_BY_TYPE[defaultFieldType][0];

    const newCondition: FilterCondition = {
      field: defaultField,
      op: defaultOp,
      value: undefined,
    };

    onChange({
      ...value,
      conditions: [...value.conditions, newCondition],
    });
  };

  const handleConditionChange = (index: number, newCondition: FilterCondition) => {
    const newConditions = [...value.conditions];
    newConditions[index] = newCondition;
    onChange({
      ...value,
      conditions: newConditions,
    });
  };

  const handleConditionRemove = (index: number) => {
    const newConditions = value.conditions.filter((_, i) => i !== index);
    onChange({
      ...value,
      conditions: newConditions,
    });
  };

  return (
    <Panel padding="none">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-neutral-50 border-b border-neutral-200">
        <div className="flex items-center gap-2 text-sm text-neutral-600">
          <Filter aria-hidden className="w-4 h-4" />
          <span>Match</span>
          <button
            type="button"
            onClick={handleOperatorToggle}
            aria-label={`Match ${value.operator === 'AND' ? 'all' : 'any'} conditions (click to switch)`}
            className="px-2 py-0.5 font-medium text-primary-700 bg-primary-100 rounded-sm hover:bg-primary-200 transition-colors"
          >
            {value.operator === 'AND' ? 'all' : 'any'}
          </button>
          <span>of the following conditions:</span>
        </div>
      </div>

      {/* Conditions */}
      <div className="p-4 space-y-2">
        {conditions.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-sm text-neutral-500 mb-3">No filters. All tasks will be included.</p>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleAddCondition}
              className="bg-primary-50 text-primary-700 hover:bg-primary-100"
              leadingIcon={<Plus />}
            >
              Add filter
            </Button>
          </div>
        ) : (
          <>
            {conditions.map((condition, index) => (
              <FilterConditionRow
                key={index}
                condition={condition}
                onChange={(newCondition) => handleConditionChange(index, newCondition)}
                onRemove={() => handleConditionRemove(index)}
                workspaceMembers={workspaceMembers}
                labels={labels}
                stateCategories={stateCategories}
                projects={projects}
              />
            ))}

            {/* Add button */}
            <Button variant="ghost" size="sm" onClick={handleAddCondition} leadingIcon={<Plus />}>
              Add filter
            </Button>
          </>
        )}
      </div>
    </Panel>
  );
}
