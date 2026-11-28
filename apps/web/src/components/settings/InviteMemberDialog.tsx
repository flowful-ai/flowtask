import { useState } from 'react';
import { Mail, Shield, User, Copy, Check, Link as LinkIcon, Users } from 'lucide-react';
import clsx from 'clsx';
import type { WorkspaceInvitation } from '../../api/workspaces';
import { useInvitationMutations } from '../../hooks/queries';
import { Button, Dialog, Field, Input, Select, SegmentedControl } from '../ui';
import { useCopyToClipboard } from '../../lib/useCopyToClipboard';

interface InviteMemberDialogProps {
  workspaceId: string;
  workspaceName: string;
  onClose: () => void;
  onInvited: () => void;
}

type InviteType = 'email' | 'generic';

const MAX_USES_OPTIONS = [
  { value: 1, label: '1 use' },
  { value: 5, label: '5 uses' },
  { value: 10, label: '10 uses' },
  { value: 25, label: '25 uses' },
  { value: null, label: 'Unlimited' },
] as const;

export function InviteMemberDialog({
  workspaceId,
  workspaceName,
  onClose,
  onInvited,
}: InviteMemberDialogProps) {
  const [step, setStep] = useState<'form' | 'success'>('form');
  const [inviteType, setInviteType] = useState<InviteType>('email');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [maxUses, setMaxUses] = useState<number | null>(5);
  const { create } = useInvitationMutations(workspaceId);
  const isSubmitting = create.isPending;
  const [error, setError] = useState<string | null>(null);
  const [createdInvitation, setCreatedInvitation] = useState<WorkspaceInvitation | null>(null);
  const { isCopied, copy, reset: resetCopied } = useCopyToClipboard();
  const copied = isCopied();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // For email invites, email is required
    if (inviteType === 'email' && !email.trim()) return;

    setError(null);

    try {
      const response = await create.mutateAsync({
        email: inviteType === 'email' ? email.trim() : null,
        role,
        maxUses: inviteType === 'generic' ? maxUses : 1,
      });
      setCreatedInvitation(response);
      setStep('success');
    } catch (err) {
      // The mutation is silent: the error is shown inline in the form.
      setError(err instanceof Error ? err.message : 'Failed to create invitation');
    }
  };

  const handleInviteAnother = () => {
    setStep('form');
    setInviteType('email');
    setEmail('');
    setRole('member');
    setMaxUses(5);
    setCreatedInvitation(null);
    resetCopied();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Mail aria-hidden className="w-5 h-5 text-neutral-600" />
          {step === 'form' ? 'Invite to Workspace' : 'Invitation Created'}
        </span>
      }
    >
      <div>
        {step === 'form' ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-sm text-neutral-600">
              Invite someone to join <span className="font-medium">{workspaceName}</span>. They'll
              receive a link to accept the invitation.
            </p>

            {error && (
              <p role="alert" className="p-3 text-sm text-red-600 bg-red-50 rounded-lg">
                {error}
              </p>
            )}

            <div>
              <span aria-hidden className="block text-sm font-medium text-neutral-700 mb-2">
                Invite Type
              </span>
              <SegmentedControl
                label="Invite Type"
                variant="soft"
                block
                value={inviteType}
                onChange={setInviteType}
                options={[
                  { value: 'email', label: 'Email Invite', icon: <Mail /> },
                  { value: 'generic', label: 'Generic Link', icon: <LinkIcon /> },
                ]}
              />
            </div>

            {inviteType === 'email' ? (
              <Field label="Email Address" id="invite-email">
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  required
                  autoFocus
                />
              </Field>
            ) : (
              <div className="bg-purple-50 rounded-lg p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <Users className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-purple-900">Generic Invite Link</p>
                    <p className="text-xs text-purple-700 mt-1">
                      Anyone with this link can join the workspace. Useful for team onboarding or
                      events.
                    </p>
                  </div>
                </div>
                <Field label="Usage Limit" id="invite-max-uses" labelClassName="text-purple-900!">
                  <Select
                    value={maxUses === null ? 'unlimited' : maxUses}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMaxUses(val === 'unlimited' ? null : Number(val));
                    }}
                  >
                    {MAX_USES_OPTIONS.map((opt) => (
                      <option
                        key={opt.value === null ? 'unlimited' : opt.value}
                        value={opt.value === null ? 'unlimited' : opt.value}
                      >
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}

            <div>
              <span
                id="invite-role-label"
                className="block text-sm font-medium text-neutral-700 mb-2"
              >
                Role
              </span>
              <div
                role="group"
                aria-labelledby="invite-role-label"
                className="grid grid-cols-2 gap-3"
              >
                <button
                  type="button"
                  onClick={() => setRole('member')}
                  aria-pressed={role === 'member'}
                  className={clsx(
                    'p-3 rounded-lg border-2 text-left transition-colors',
                    role === 'member'
                      ? 'border-primary-500 bg-primary-50'
                      : 'border-neutral-200 hover:border-neutral-300'
                  )}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <User className="w-4 h-4 text-neutral-600" />
                    <span className="font-medium text-neutral-900">Member</span>
                  </div>
                  <p className="text-xs text-neutral-500">Can view and edit tasks, create views</p>
                </button>

                <button
                  type="button"
                  onClick={() => setRole('admin')}
                  aria-pressed={role === 'admin'}
                  className={clsx(
                    'p-3 rounded-lg border-2 text-left transition-colors',
                    role === 'admin'
                      ? 'border-primary-500 bg-primary-50'
                      : 'border-neutral-200 hover:border-neutral-300'
                  )}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <Shield className="w-4 h-4 text-blue-600" />
                    <span className="font-medium text-neutral-900">Admin</span>
                  </div>
                  <p className="text-xs text-neutral-500">
                    Full access including member management
                  </p>
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || (inviteType === 'email' && !email.trim())}
              >
                {isSubmitting ? 'Creating...' : 'Create Invitation'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="text-center py-2">
              <div
                className={clsx(
                  'w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3',
                  createdInvitation?.isGeneric ? 'bg-purple-100' : 'bg-green-100'
                )}
              >
                {createdInvitation?.isGeneric ? (
                  <LinkIcon className="w-6 h-6 text-purple-600" />
                ) : (
                  <Check className="w-6 h-6 text-green-600" />
                )}
              </div>
              <p className="text-sm text-neutral-600">
                {createdInvitation?.isGeneric ? (
                  'Generic invite link created'
                ) : (
                  <>
                    Invitation created for{' '}
                    <span className="font-medium">{createdInvitation?.email}</span>
                  </>
                )}
              </p>
            </div>

            <div
              className={clsx(
                'rounded-lg p-4',
                createdInvitation?.isGeneric ? 'bg-purple-50' : 'bg-neutral-50'
              )}
            >
              <p
                className={clsx(
                  'block text-sm font-medium mb-2',
                  createdInvitation?.isGeneric ? 'text-purple-900' : 'text-neutral-700'
                )}
              >
                Invite Link
              </p>
              <div className="flex items-center gap-2">
                <div
                  className={clsx(
                    'flex-1 flex items-center gap-2 px-3 py-2 border rounded-lg text-sm overflow-hidden',
                    createdInvitation?.isGeneric
                      ? 'bg-white border-purple-200 text-purple-700'
                      : 'bg-white border-neutral-200 text-neutral-600'
                  )}
                >
                  <LinkIcon
                    className={clsx(
                      'w-4 h-4 shrink-0',
                      createdInvitation?.isGeneric ? 'text-purple-400' : 'text-neutral-400'
                    )}
                  />
                  <span className="truncate">{createdInvitation?.inviteUrl}</span>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (createdInvitation) void copy(createdInvitation.inviteUrl);
                  }}
                  leadingIcon={copied ? <Check /> : <Copy />}
                  className={clsx(copied && 'bg-green-100 text-green-700 border-green-200')}
                >
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
              <p
                className={clsx(
                  'text-xs mt-2',
                  createdInvitation?.isGeneric ? 'text-purple-700' : 'text-neutral-500'
                )}
              >
                {createdInvitation?.isGeneric ? (
                  <>
                    {createdInvitation.maxUses === null
                      ? 'Unlimited uses'
                      : `Can be used ${createdInvitation.maxUses} time${createdInvitation.maxUses === 1 ? '' : 's'}`}
                    . The link expires in 7 days.
                  </>
                ) : (
                  <>Share this link with {createdInvitation?.email}. The link expires in 7 days.</>
                )}
              </p>
            </div>

            <div className="flex justify-between items-center pt-2">
              <Button variant="link" onClick={handleInviteAnother}>
                + Create another invite
              </Button>
              <Button
                onClick={() => {
                  onInvited();
                  onClose();
                }}
              >
                Done
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
