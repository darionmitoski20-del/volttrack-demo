import { errorMessage } from '@/lib/supabase';
import { useRemoveMember } from '@/hooks/useEmployees';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export type CrewToDelete = { id: string; name: string };

/** Owner only (also checked in the database): delete a crew member, keep the hours they worked. */
export function DeleteCrewDialog({ member, onClose, onDeleted }: { member: CrewToDelete | null; onClose: () => void; onDeleted?: () => void }) {
  const remove = useRemoveMember();
  const { showToast } = useToast();
  const close = () => {
    remove.reset();
    onClose();
  };
  return (
    <ConfirmDialog
      open={!!member}
      title={`Delete ${member?.name ?? 'crew member'}?`}
      message={
        <div className="space-y-3">
          <p>They can no longer sign in, and they leave the crew list, job sites, schedule and chat.</p>
          <p>Their hours and timesheets stay in Reports, because you may need them for payroll. A shift that is still running ends now.</p>
          <p>Only away for a while? Use Deactivate instead.</p>
          {remove.isError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-700">{errorMessage(remove.error, 'Could not delete. Please try again.')}</p>}
        </div>
      }
      confirmLabel="Delete"
      loading={remove.isPending}
      onCancel={close}
      onConfirm={() => {
        if (!member) return;
        remove.mutate(member.id, {
          onSuccess: () => {
            showToast(`${member.name} was deleted`, 'Their hours stay in Reports.');
            close();
            onDeleted?.();
          },
        });
      }}
    />
  );
}
