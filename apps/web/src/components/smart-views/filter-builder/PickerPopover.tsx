import { useState, type MouseEvent, type ReactNode } from 'react';
import { X, ChevronDown } from 'lucide-react';
import clsx from 'clsx';
import { toggleValue } from '../../../lib/array';
import { Badge, ColorDot, Popover, PopoverContent, PopoverTrigger, controlClasses } from '../../ui';

/** Popover triggers look like the compact Select. */
const TRIGGER_CLASSES = clsx(
  controlClasses('sm'),
  'flex items-center justify-between text-left hover:border-neutral-300'
);

/** A selected value as the trigger shows it. */
export interface PickerChip {
  value: string;
  label: string;
  /** Colour dot before the label: `null` draws the default dot, omit it for none. */
  dot?: string | null;
  tone?: 'primary' | 'outline';
}

export interface PickerPopoverProps {
  /** `single` replaces the value and closes on pick; `multi` toggles and shows removable chips. */
  mode: 'single' | 'multi';
  /** Selected values (at most one in single mode). */
  value: string[];
  onChange: (value: string[]) => void;
  /** The selection as the trigger shows it, in display order. */
  chips: PickerChip[];
  placeholder: string;
  /** Width of the popover. */
  contentClassName: string;
  /** The popover body; `pick` selects (single) or toggles (multi) a value. */
  children: (pick: (value: string) => void) => ReactNode;
}

/** Select-styled trigger opening a popover body (the filter builder's custom pickers). */
export function PickerPopover({
  mode,
  value,
  onChange,
  chips,
  placeholder,
  contentClassName,
  children,
}: PickerPopoverProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [first] = chips;

  const pick = (picked: string) => {
    if (mode === 'multi') {
      onChange(toggleValue(value, picked));
    } else {
      onChange([picked]);
      setIsOpen(false);
    }
  };

  const remove = (e: MouseEvent, removed: string) => {
    e.stopPropagation();
    onChange(value.filter((v) => v !== removed));
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-haspopup="listbox" className={TRIGGER_CLASSES}>
          <div className="flex flex-wrap gap-1 flex-1 min-w-0">
            {!first ? (
              <span className="text-neutral-400">{placeholder}</span>
            ) : mode === 'single' ? (
              <span className="flex items-center gap-2 text-neutral-900">
                {first.dot !== undefined && <ColorDot color={first.dot} size="md" />}
                {first.label}
              </span>
            ) : (
              chips.map((chip) => (
                <Badge key={chip.value} shape="pill" tone={chip.tone}>
                  {chip.dot !== undefined && <ColorDot color={chip.dot} size="xs" />}
                  {chip.label}
                  <X
                    className="w-3 h-3 cursor-pointer hover:opacity-75"
                    onClick={(e) => remove(e, chip.value)}
                  />
                </Badge>
              ))
            )}
          </div>
          <ChevronDown
            className={clsx('w-4 h-4 text-neutral-400 ml-2 shrink-0', isOpen && 'rotate-180')}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={clsx(contentClassName, 'p-0! overflow-hidden')}>
        {children(pick)}
      </PopoverContent>
    </Popover>
  );
}
