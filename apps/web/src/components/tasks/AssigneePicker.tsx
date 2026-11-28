import { useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import clsx from 'clsx';
import { matchesMember } from '../../lib/members';
import { Avatar, Input } from '../ui';

export interface Assignee {
  id: string;
  name: string | null;
  email: string;
  avatarUrl?: string | null;
}

/** Subset of WorkspaceMemberDto the picker needs. */
export interface PickerMember {
  userId: string;
  user: Assignee;
}

export interface AssigneeOptionsProps {
  currentAssignees: Assignee[];
  workspaceMembers: PickerMember[];
  /** Called with the member's user id; the caller adds or removes. */
  onToggle: (userId: string) => void;
  isLoading?: boolean;
  /** Rendered above the search box (e.g. a "current user" shortcut). */
  header?: ReactNode;
}

/** Searchable member list (the body of the assignee popover); reusable in other popovers. */
export function AssigneeOptions({
  currentAssignees,
  workspaceMembers,
  onToggle,
  isLoading,
  header,
}: AssigneeOptionsProps) {
  const [search, setSearch] = useState('');
  const assigneeIds = new Set(currentAssignees.map((a) => a.id));
  const filteredMembers = workspaceMembers.filter((member) => matchesMember(member, search));

  return (
    <>
      {header}
      <div className="p-2 border-b border-neutral-100">
        <Input
          size="sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search members..."
          aria-label="Search members"
          autoFocus
        />
      </div>
      <div className="max-h-48 overflow-y-auto" role="listbox" aria-label="Members">
        {filteredMembers.length === 0 ? (
          <div className="px-3 py-4 text-sm text-neutral-400 text-center">
            {search ? 'No members found' : 'No members available'}
          </div>
        ) : (
          filteredMembers.map((member) => {
            const isAssigned = assigneeIds.has(member.user.id);
            return (
              <button
                key={member.userId}
                type="button"
                role="option"
                aria-selected={isAssigned}
                onClick={() => onToggle(member.user.id)}
                disabled={isLoading}
                className={clsx(
                  'w-full flex items-center space-x-3 px-3 py-2 text-left hover:bg-neutral-50 transition-colors',
                  isAssigned && 'bg-primary-50'
                )}
              >
                <Avatar
                  src={member.user.avatarUrl}
                  name={member.user.name}
                  email={member.user.email}
                  size="md"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-neutral-900 truncate">
                    {member.user.name || member.user.email}
                  </p>
                  {member.user.name && (
                    <p className="text-xs text-neutral-500 truncate">{member.user.email}</p>
                  )}
                </div>
                {isAssigned && <Check className="w-4 h-4 text-primary-600 shrink-0" aria-hidden />}
              </button>
            );
          })
        )}
      </div>
    </>
  );
}
