import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';
import { toBase64 } from './useVehicles';
import type { AiChat, AiMessage } from '@/lib/database.types';

export function useAiChats() {
  const { companyId, userId } = useCompanyContext();
  return useQuery({
    queryKey: ['ai-chats', companyId, userId],
    queryFn: async (): Promise<AiChat[]> => {
      const { data, error } = await supabase.from('ai_chats').select('*').eq('company_id', companyId).eq('user_id', userId).order('updated_at', { ascending: false }).limit(200);
      if (error) throw error;
      return data;
    },
  });
}

export function useAiMessages(chatId: string | null) {
  return useQuery({
    queryKey: ['ai-messages', chatId],
    enabled: !!chatId,
    queryFn: async (): Promise<AiMessage[]> => {
      const { data, error } = await supabase.from('ai_messages').select('*').eq('chat_id', chatId!).order('created_at');
      if (error) throw error;
      return data;
    },
  });
}

export function useAiUsageToday() {
  const { companyId, userId, timezone } = useCompanyContext();
  const day = new Date().toLocaleDateString('en-CA', { timeZone: timezone });
  return useQuery({
    queryKey: ['ai-usage', companyId, userId, day],
    queryFn: async () => {
      const { data } = await supabase.from('ai_usage_daily').select('questions, photos').eq('company_id', companyId).eq('user_id', userId).eq('day', day).maybeSingle();
      return (data as { questions: number; photos: number } | null) ?? { questions: 0, photos: 0 };
    },
  });
}

export function useAskVolt() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ chatId, text, photo, voice }: { chatId: string | null; text: string; photo: File | null; voice: boolean }) => {
      let image: string | undefined; let imagePath: string | undefined;
      if (photo) {
        image = await toBase64(photo);
        const path = `${userId}/${Date.now()}.jpg`;
        const { error } = await supabase.storage.from('ask-volt').upload(path, photo, { contentType: photo.type || 'image/jpeg' });
        if (!error) imagePath = path;
      }
      const { data, error } = await supabase.functions.invoke('plan-ai', {
        body: { action: 'assistant', company_id: companyId, chat_id: chatId, text, image, image_mime: photo?.type || 'image/jpeg', image_path: imagePath, voice },
      });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const j = ctx ? await ctx.json().catch(() => null) : null;
        const e = new Error(j?.error || error.message) as Error & { chatId?: string };
        e.chatId = j?.chat_id;
        throw e;
      }
      if (data?.error) throw new Error(data.error);
      return data as { chat_id: string; message: { content: string }; usage: { questions: number; photos: number }; cheap: boolean };
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['ai-chats'] });
      void qc.invalidateQueries({ queryKey: ['ai-messages'] });
      void qc.invalidateQueries({ queryKey: ['ai-usage'] });
      void qc.invalidateQueries({ queryKey: ['demo-ai-left'] });
    },
  });
}

export function useDeleteAiChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (chat: AiChat) => {
      const { data: msgs } = await supabase.from('ai_messages').select('image_path').eq('chat_id', chat.id).not('image_path', 'is', null);
      const paths = (msgs ?? []).map((m) => (m as { image_path: string }).image_path).filter(Boolean);
      if (paths.length) await supabase.storage.from('ask-volt').remove(paths);
      const { error } = await supabase.from('ai_chats').delete().eq('id', chat.id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ai-chats'] }),
  });
}

export async function askVoltPhotoUrl(path: string) {
  const { data } = await supabase.storage.from('ask-volt').createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}
