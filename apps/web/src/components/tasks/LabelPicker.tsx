import { useState } from 'react';
import { Check } from 'lucide-react';
import clsx from 'clsx';
import type { LabelDto } from '../../api/types';
import { ColorDot, Input } from '../ui';

export type PickerLabel = Pick<LabelDto, 'id' | 'name' | 'color'>;

export interface LabelOptionsProps {
  currentLabels: PickerLabel[];
  projectLabels: PickerLabel[];
  onToggle: (labelId: string) => void;
  isLoading?: boolean;
}

/** Searchable, multi-select label list (the body of the label popover). */
export function LabelOptions({
  currentLabels,
  projectLabels,
  onToggle,
  isLoading,
}: LabelOptionsProps) {
  const [search, setSearch] = useState('');
  const labelIds = new Set(currentLabels.map((l) => l.id));
  const query = search.toLowerCase();
  const filteredLabels = projectLabels.filter((label) => label.name.toLowerCase().includes(query));

  return (
    <>
      <div className="p-2 border-b border-neutral-100">
        <Input
          size="sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search labels..."
          aria-label="Search labels"
          autoFocus
        />
      </div>
      <div
        className="max-h-48 overflow-y-auto"
        role="listbox"
        aria-multiselectable="true"
        aria-label="Labels"
      >
        {filteredLabels.length === 0 ? (
          <div className="px-3 py-4 text-sm text-neutral-400 text-center">
            {search ? 'No labels found' : 'No labels available'}
          </div>
        ) : (
          filteredLabels.map((label) => {
            const isSelected = labelIds.has(label.id);
            return (
              <button
                key={label.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => onToggle(label.id)}
                disabled={isLoading}
                className={clsx(
                  'w-full flex items-center space-x-3 px-3 py-2 text-left hover:bg-neutral-50 transition-colors',
                  isSelected && 'bg-primary-50'
                )}
              >
                <ColorDot color={label.color} size="md" />
                <span className="flex-1 text-sm text-neutral-700 truncate">{label.name}</span>
                {isSelected && <Check className="w-4 h-4 text-primary-600 shrink-0" aria-hidden />}
              </button>
            );
          })
        )}
      </div>
    </>
  );
}
