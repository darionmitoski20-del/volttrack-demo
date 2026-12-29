import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/features/auth/AuthProvider';

export const TRIAL_URL = 'https://volttracking.app/#early-access';

/** The public demo (and the made-up sample companies): visitors have no login of their own. */
export function useIsDemo() {
  return !!useAuth().session?.user.is_anonymous;
}

/** How many AI questions this demo visitor still has. null = no limit from the demo. The server checks it again. */
export function useDemoAiLeft(): number | null {
  const { session } = useAuth();
  const demo = useIsDemo();
  const q = useQuery({
    queryKey: ['demo-ai-left', session?.user.id],
    enabled: demo,
    queryFn: async (): Promise<number> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('demo_ai_left');
      if (error) throw error;
      return data as number;
    },
  });
  return demo ? q.data ?? null : null;
}

/** How many photos AI still reads for this demo visitor. null = not the demo, or not known yet. */
export function useDemoPhotosLeft(): number | null {
  const { session } = useAuth();
  const demo = useIsDemo();
  const q = useQuery({
    queryKey: ['demo-photos-left', session?.user.id],
    enabled: demo,
    queryFn: async (): Promise<number> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('demo_photos_left');
      if (error) throw error;
      return data as number;
    },
  });
  return demo ? q.data ?? null : null;
}

/** What is off in the demo, and where to get it. */
export function DemoNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl bg-volt-50 px-3.5 py-3 text-sm text-ink">
      {children}{' '}
      <a href={TRIAL_URL} target="_blank" rel="noopener" className="whitespace-nowrap font-semibold underline underline-offset-2">Start a free trial</a>
    </p>
  );
}
