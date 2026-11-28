import { Input } from '../ui';

/** Date input plus "Clear due date" (the body of the due date popover). */
export function DueDateOptions({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (date: string | null) => void;
}) {
  // Format value for input (YYYY-MM-DD)
  const inputValue = value ? value.split('T')[0] : '';
  return (
    <>
      <Input
        size="sm"
        type="date"
        value={inputValue}
        aria-label="Due date"
        onChange={(e) => onChange(e.target.value || null)}
        className="py-2"
        autoFocus
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className="mt-2 w-full px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 rounded-lg transition-colors"
        >
          Clear due date
        </button>
      )}
    </>
  );
}
