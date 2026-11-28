import { useState } from 'react';
import { ColorDot, Input, Select } from '../../ui';
import { Check } from 'lucide-react';
import clsx from 'clsx';
import { AssigneeOptions, type PickerMember } from '../../tasks/AssigneePicker';
import { LabelOptions, type PickerLabel } from '../../tasks/LabelPicker';
import type { FilterFieldType } from './constants';
import { DATE_TEMPLATES, USER_TEMPLATES, operatorSupportsMultiple } from './constants';
import { PRIORITY_OPTIONS } from '../../../lib/priority';
import { PickerPopover, type PickerChip, type PickerPopoverProps } from './PickerPopover';
import type { FilterCondition, FilterOperator } from '@flowtask/shared';

interface SelectOption {
  value: string;
  label: string;
  color?: string;
}

/** The workspace data the value inputs pick from. */
export interface FilterValueSources {
  workspaceMembers: PickerMember[];
  labels: PickerLabel[];
  stateCategories: SelectOption[];
  projects: { id: string; name: string }[];
}

/** Values this editor writes into a filter condition. */
export type FilterValue = string | number | string[] | undefined;

function asString(value: FilterCondition['value']): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: FilterCondition['value']): number {
  return typeof value === 'number' ? value : 0;
}

function asStringArray(value: FilterCondition['value']): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

interface FilterValueInputProps extends FilterValueSources {
  fieldType: FilterFieldType;
  operator: FilterOperator;
  /** The condition's stored value (shape depends on the field type and operator). */
  value: FilterCondition['value'];
  onChange: (value: FilterValue) => void;
}

/** What a popover picker edits: a list of ids, holding one id for a single-value operator. */
type PickerValueProps = Pick<PickerPopoverProps, 'mode' | 'value' | 'onChange'>;

export function FilterValueInput({
  fieldType,
  operator,
  value,
  onChange,
  workspaceMembers,
  labels,
  stateCategories,
  projects,
}: FilterValueInputProps) {
  const isMultiple = operatorSupportsMultiple(operator);
  const single = asString(value);
  const picker: PickerValueProps = isMultiple
    ? { mode: 'multi', value: asStringArray(value), onChange }
    : { mode: 'single', value: single ? [single] : [], onChange: ([id]) => onChange(id) };

  switch (fieldType) {
    case 'text':
      return <TextInput value={asString(value)} onChange={onChange} />;

    case 'number':
      return <NumberInput value={asNumber(value)} onChange={onChange} />;

    case 'priority':
      return isMultiple ? (
        <MultiSelect {...picker} options={PRIORITY_OPTIONS} placeholder="Select priorities..." />
      ) : (
        <SingleSelect
          options={PRIORITY_OPTIONS}
          value={asString(value)}
          onChange={onChange}
          placeholder="Select priority..."
        />
      );

    case 'state_category':
      return isMultiple ? (
        <MultiSelect {...picker} options={stateCategories} placeholder="Select states..." />
      ) : (
        <SingleSelect
          options={stateCategories}
          value={asString(value)}
          onChange={onChange}
          placeholder="Select state..."
        />
      );

    case 'date':
      return <DateInput value={asString(value)} onChange={onChange} />;

    case 'user':
      return <UserSelect {...picker} members={workspaceMembers} />;

    case 'label':
      return <LabelSelect {...picker} labels={labels} />;

    case 'project': {
      const projectOptions = projects.map((p) => ({ value: p.id, label: p.name }));
      return isMultiple ? (
        <MultiSelect {...picker} options={projectOptions} placeholder="Select projects..." />
      ) : (
        <SingleSelect
          options={projectOptions}
          value={asString(value)}
          onChange={onChange}
          placeholder="Select project..."
        />
      );
    }

    default:
      return <TextInput value={asString(value)} onChange={onChange} />;
  }
}

// Text input
function TextInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Input
      size="sm"
      type="text"
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Enter value..."
    />
  );
}

// Number input
function NumberInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <Input
      size="sm"
      type="number"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : 0)}
      placeholder="Enter number..."
    />
  );
}

// Single select dropdown
function SingleSelect({
  options,
  value,
  onChange,
  placeholder,
}: {
  options: readonly SelectOption[];
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <Select size="sm" value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </Select>
  );
}

/** Option rows, with a check on the selected ones. */
function OptionRows({
  options,
  selected,
  onPick,
}: {
  options: readonly SelectOption[];
  selected: string[];
  onPick: (value: string) => void;
}) {
  return (
    <>
      {options.map((opt) => {
        const isSelected = selected.includes(opt.value);
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onPick(opt.value)}
            className={clsx(
              'w-full flex items-center justify-between px-3 py-2 text-sm text-left hover:bg-neutral-50',
              isSelected && 'bg-primary-50'
            )}
          >
            <span className="flex items-center gap-2">
              {opt.color && <ColorDot color={opt.color} size="md" />}
              {opt.label}
            </span>
            {isSelected && <Check className="w-4 h-4 text-primary-600" />}
          </button>
        );
      })}
    </>
  );
}

// Multi-select with tags
function MultiSelect({
  options,
  placeholder,
  ...picker
}: PickerValueProps & { options: readonly SelectOption[]; placeholder: string }) {
  const chips = options
    .filter((opt) => picker.value.includes(opt.value))
    .map(({ value, label, color }) => ({ value, label, dot: color }));

  return (
    <PickerPopover
      {...picker}
      chips={chips}
      placeholder={placeholder}
      contentClassName="w-(--radix-popover-trigger-width)"
    >
      {(pick) => (
        <div className="max-h-48 overflow-y-auto">
          <OptionRows options={options} selected={picker.value} onPick={pick} />
        </div>
      )}
    </PickerPopover>
  );
}

// Date input with templates
function DateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [inputMode, setInputMode] = useState<'template' | 'custom'>(
    value?.startsWith('{{') ? 'template' : 'custom'
  );

  const selectedTemplate = DATE_TEMPLATES.find((t) => t.value === value);
  const displayValue = selectedTemplate?.label || (value && !value.startsWith('{{') ? value : '');

  // Only template picks go through the popover (which then closes).
  const handleTemplateSelect = ([templateValue]: string[]) => {
    onChange(templateValue);
    setInputMode('template');
  };

  const handleCustomDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange(e.target.value);
    setInputMode('custom');
  };

  return (
    <PickerPopover
      mode="single"
      value={value ? [value] : []}
      onChange={handleTemplateSelect}
      chips={displayValue ? [{ value, label: displayValue }] : []}
      placeholder="Select date..."
      contentClassName="w-64"
    >
      {(pick) => (
        <>
          <div className="p-2 border-b border-neutral-100">
            <p className="text-xs font-medium text-neutral-500 mb-2">Quick options</p>
            <div className="space-y-1">
              {DATE_TEMPLATES.map((template) => (
                <button
                  key={template.value}
                  type="button"
                  onClick={() => pick(template.value)}
                  className={clsx(
                    'w-full px-2 py-1.5 text-sm text-left rounded-sm hover:bg-neutral-100',
                    value === template.value && 'bg-primary-50 text-primary-700'
                  )}
                >
                  {template.label}
                </button>
              ))}
            </div>
          </div>
          <div className="p-2">
            <p className="text-xs font-medium text-neutral-500 mb-2">Specific date</p>
            <Input
              size="sm"
              type="date"
              value={inputMode === 'custom' && value && !value.startsWith('{{') ? value : ''}
              onChange={handleCustomDateChange}
            />
          </div>
        </>
      )}
    </PickerPopover>
  );
}

// User select: the "current user" template above the member list
function UserSelect({ members, ...picker }: PickerValueProps & { members: PickerMember[] }) {
  const selectedMembers = members.filter((m) => picker.value.includes(m.user.id));
  const chips: PickerChip[] = [
    ...USER_TEMPLATES.filter((t) => picker.value.includes(t.value)).map(
      (t): PickerChip => ({ value: t.value, label: t.label, tone: 'primary' })
    ),
    ...selectedMembers.map((m) => ({ value: m.user.id, label: m.user.name || m.user.email })),
  ];

  return (
    <PickerPopover
      {...picker}
      chips={chips}
      placeholder={picker.mode === 'multi' ? 'Select users...' : 'Select user...'}
      contentClassName="w-64"
    >
      {(pick) => (
        <AssigneeOptions
          currentAssignees={selectedMembers.map((m) => m.user)}
          workspaceMembers={members}
          onToggle={pick}
          header={
            <div className="border-b border-neutral-100">
              <OptionRows options={USER_TEMPLATES} selected={picker.value} onPick={pick} />
            </div>
          }
        />
      )}
    </PickerPopover>
  );
}

// Label select
function LabelSelect({ labels, ...picker }: PickerValueProps & { labels: PickerLabel[] }) {
  const selectedLabels = labels.filter((l) => picker.value.includes(l.id));
  const chips = selectedLabels.map(
    (l): PickerChip => ({ value: l.id, label: l.name, dot: l.color, tone: 'outline' })
  );

  return (
    <PickerPopover
      {...picker}
      chips={chips}
      placeholder={picker.mode === 'multi' ? 'Select labels...' : 'Select label...'}
      contentClassName="w-56"
    >
      {(pick) => (
        <LabelOptions currentLabels={selectedLabels} projectLabels={labels} onToggle={pick} />
      )}
    </PickerPopover>
  );
}
