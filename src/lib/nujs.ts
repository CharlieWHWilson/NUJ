import { supabase } from "@/lib/supabase";
import { syncAttentionBadgeCount } from "@/lib/attentionBadge";

// Acknowledges a received NUJ and lets the sender know. Shared by the dashboard and the
// lock-screen "Got it" notification action; both writes are idempotent.
export const acknowledgeNujAndNotifySender = async (nujId: string) => {
  const acknowledgedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("nujs")
    .update({ acknowledged_at: acknowledgedAt })
    .eq("id", nujId)
    .select("id, sender_user_id, recipient_user_id")
    .single();

  if (error) throw error;

  const row = data as { id: string; sender_user_id: string | null; recipient_user_id: string } | null;
  if (row?.sender_user_id && row.sender_user_id !== row.recipient_user_id) {
    const { error: pushError } = await supabase.functions.invoke("send-nuj-push", {
      body: { data: { type: "nuj_acknowledged", nujId: row.id, acknowledgedAt } },
    });
    // Keep acknowledge UX successful even if notification delivery fails.
    if (pushError) console.warn("Failed to send acknowledgement push", pushError.message);
  }

  await syncAttentionBadgeCount();
  return row;
};
