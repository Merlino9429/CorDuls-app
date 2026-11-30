import { monthKey } from './partners';
import { supabase } from './supabase';
import type { Partner, PartnerPayout } from './types';

export interface MonthStats {
  month: string;              // "2026-11"
  completed: number;
  open: number;
  net_cents: number;          // prodotti degli ordini completati (esclusa consegna)
  commission_cents: number;
  payout: PartnerPayout | null;
}

type OrderRow = { partner_id: string; status: string; created_at: string; total_cents: number; delivery_fee_cents: number; partner_commission_cents: number };

/** Statistiche mensili per locale, calcolate dagli ordini (visibili solo all'admin). */
export async function loadPartnerStats(partnerIds?: string[]) {
  let q = supabase.from('orders')
    .select('partner_id, status, created_at, total_cents, delivery_fee_cents, partner_commission_cents')
    .not('partner_id', 'is', null).order('created_at', { ascending: false }).limit(5000);
  let pq = supabase.from('partner_payouts').select('*');
  if (partnerIds) { q = q.in('partner_id', partnerIds); pq = pq.in('partner_id', partnerIds); }
  const [{ data: orders }, { data: payouts }] = await Promise.all([q, pq]);

  const stats = new Map<string, Map<string, MonthStats>>();
  const get = (pid: string, m: string) => {
    const byMonth = stats.get(pid) ?? new Map<string, MonthStats>();
    stats.set(pid, byMonth);
    const cur = byMonth.get(m) ?? { month: m, completed: 0, open: 0, net_cents: 0, commission_cents: 0, payout: null };
    byMonth.set(m, cur);
    return cur;
  };
  for (const o of (orders ?? []) as OrderRow[]) {
    const s = get(o.partner_id, monthKey(o.created_at));
    if (o.status === 'completed') {
      s.completed++;
      s.net_cents += o.total_cents - o.delivery_fee_cents;
      s.commission_cents += o.partner_commission_cents;
    } else if (['received', 'preparing', 'ready', 'out_for_delivery'].includes(o.status)) {
      s.open++;
    }
  }
  for (const p of (payouts ?? []) as PartnerPayout[]) get(p.partner_id, p.month.slice(0, 7)).payout = p;

  const byPartner = (pid: string) => [...(stats.get(pid)?.values() ?? [])].sort((a, b) => b.month.localeCompare(a.month));
  return { byPartner };
}

export async function loadPartners() {
  const { data } = await supabase.from('partners').select('*').order('name');
  return (data as Partner[]) ?? [];
}
