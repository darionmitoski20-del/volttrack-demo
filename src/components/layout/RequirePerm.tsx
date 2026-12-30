import { Link, Outlet } from 'react-router-dom';
import { UsersRound } from 'lucide-react';
import { useMyManager, type Perm } from '@/hooks/useManagers';
import { EmptyState, SkeletonRows } from '@/components/ui/states';

/** Manager pages: open only while the owner has the right switched on. The database refuses as well. */
export function RequirePerm({ perm }: { perm?: Perm }) {
  const { me, loading } = useMyManager();
  if (loading) return <SkeletonRows rows={4} />;
  if (me && (!perm || me.perms.includes(perm))) return <Outlet />;
  return (
    <div className="mx-auto max-w-md pt-10">
      <EmptyState
        icon={UsersRound}
        title={me ? 'The owner turned this off' : 'This page is for managers'}
        description={me ? 'It can be switched on again in Crew.' : 'The owner can make you a manager in Crew.'}
        action={<Link to={me ? '/me/crew' : '/me'} className="text-sm font-semibold text-ink underline underline-offset-4">{me ? 'Back to My crew' : 'Back to Home'}</Link>}
      />
    </div>
  );
}
