import { toast } from '../components/ui/Toast';

/** Copy the task's full-page URL, with a toast either way. */
export function copyTaskLink(taskId: string): void {
  navigator.clipboard.writeText(`${window.location.origin}/task/${taskId}`).then(
    () => toast.success('Link copied'),
    () => toast.error('Could not copy the link')
  );
}
