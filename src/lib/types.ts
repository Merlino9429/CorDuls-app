export type Role = 'customer' | 'admin';

export interface Profile {
  id: string;
  full_name: string | null;
  phone: string | null;
  address: string | null;
  email: string | null;
  card_number: string;
  welcome_sent_at?: string | null;
  role: Role;
  marketing_consent?: boolean;
}

export interface Category {
  id: string;
  name: string;
  sort_order: number;
  active: boolean;
}

export interface Product {
  id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  price_cents: number;
  image_url: string | null;
  allergens: string | null;
  available: boolean;
  featured: boolean;
  sort_order: number;
  /** etichetta sul prodotto, es. "Limited edition" */
  badge?: string | null;
  /** pezzi a magazzino (null = illimitati) */
  stock?: number | null;
  /** ogni N pezzi, 1 in omaggio */
  bonus_every?: number | null;
  /** foto a scorrimento sopra la scelta dei gusti */
  gallery?: { url: string; caption?: string | null; option_id?: string | null }[] | null;
}

export interface ComboItem {
  product_id: string;
  quantity: number;
  products?: Pick<Product, 'id' | 'name'> | null;
}

export interface Combo {
  id: string;
  name: string;
  description: string | null;
  price_cents: number;
  image_url: string | null;
  available: boolean;
  sort_order: number;
  combo_items?: ComboItem[];
  combo_slots?: ComboSlot[];
}

export type SlotRuleMode = 'included' | 'paid' | 'hidden';

export interface ComboSlot {
  id: string;
  combo_id: string;
  name: string;
  sort_order: number;
  combo_slot_products?: { product_id: string; sort_order: number; products: Product | null }[];
  combo_slot_modifier_rules?: { group_id: string; mode: SlotRuleMode; max_select: number | null }[];
}

export type DiscountType = 'percent' | 'fixed' | 'none' | 'second_half';

export interface Promotion {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  code: string | null;
  discount_type: DiscountType;
  discount_value: number;
  min_order_cents: number;
  starts_at: string | null;
  ends_at: string | null;
  active: boolean;
  show_in_app: boolean;
  sort_order: number;
  /** promo personale: solo questo cliente può usarla */
  user_id?: string | null;
  /** usabile una sola volta per cliente */
  single_use?: boolean;
  /** promo "secondo a metà": prodotto e gusti che la fanno scattare */
  rule?: { product_id?: string; option_names?: string[] } | null;
  /** azzera la consegna, in aggiunta agli altri sconti */
  free_delivery?: boolean;
}

export interface StoreSettings {
  id: 1;
  store_name: string;
  address: string | null;
  phone: string | null;
  opening_hours: string | null;
  accepting_orders: boolean;
  orders_resume_at: string | null;
  /** orari strutturati: apertura/chiusura automatica e preordini */
  hours?: import('./hours').Hours | null;
  /** fino a quanti giorni prima si può preordinare */
  preorder_days?: number | null;
  orders_email: string | null;
  alexa_enabled?: boolean;
  chat_enabled?: boolean;
  alexa_device?: string | null;
  delivery_max_km: number | null;
  store_lat: number | null;
  store_lng: number | null;
  pickup_enabled: boolean;
  delivery_enabled: boolean;
  delivery_fee_cents: number;
  delivery_min_order_cents: number;
  delivery_free_over_cents: number | null;
  cash_enabled: boolean;
  card_payments_enabled: boolean;
  prep_time_minutes: number;
  loyalty_enabled: boolean;
  points_per_euro: number;
  loyalty_welcome_points: number;
}

export interface LoyaltyReward {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  points_cost: number;
  discount_cents: number;
  active: boolean;
  sort_order: number;
}

export type LoyaltyReason = 'order' | 'redeem' | 'refund' | 'reversal' | 'manual' | 'welcome';

export interface LoyaltyTransaction {
  id: string;
  user_id: string;
  points: number;
  reason: LoyaltyReason;
  order_id: string | null;
  note: string | null;
  created_at: string;
}

export type OrderStatus =
  | 'pending_payment'
  | 'payment_failed'
  | 'received'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'completed'
  | 'cancelled';

export interface OrderItem {
  id: string;
  item_type: 'product' | 'combo';
  name: string;
  unit_price_cents: number;
  quantity: number;
  notes: string | null;
  options?: { group: string; name: string; price_cents: number }[] | null;
}

export interface Order {
  id: string;
  number: number;
  user_id: string;
  status: OrderStatus;
  fulfillment: 'pickup' | 'delivery';
  payment_method: 'sumup' | 'cash';
  paid: boolean;
  subtotal_cents: number;
  discount_cents: number;
  delivery_fee_cents: number;
  total_cents: number;
  promo_code: string | null;
  reward_title: string | null;
  points_redeemed: number;
  reward_discount_cents: number;
  partner_id?: string | null;
  partner_code?: string | null;
  partner_commission_cents?: number;
  customer_name: string;
  phone: string;
  address: string | null;
  scheduled_for: string | null;
  notes: string | null;
  receipt_done_at?: string | null;
  delivery_distance_m?: number | null;
  created_at: string;
  order_items?: OrderItem[];
}

export interface ModifierOption {
  id: string;
  group_id: string;
  name: string;
  description?: string | null;
  price_cents: number;
  available: boolean;
  sort_order: number;
  /** gusto riservato a questi prodotti (vuoto = tutti quelli del gruppo) */
  only_products?: string[] | null;
}

export interface ModifierGroup {
  id: string;
  name: string;
  min_select: number;
  max_select: number | null;
  /** prezzo fisso del gruppo, pagato una volta se si sceglie almeno un'opzione */
  price_cents: number;
  active: boolean;
  sort_order: number;
  modifier_options?: ModifierOption[];
}

export interface Partner {
  id: string;
  name: string;
  code: string;
  commission_rate: number;
  email: string | null;
  user_id: string | null;
  address: string | null;
  phone: string | null;
  active: boolean;
  /** modalità bar: ordini dal QR senza registrazione, consegnati al locale */
  guest_orders: boolean;
  welcome_sent_at: string | null;
  created_at: string;
}

export interface PartnerPayout {
  id: string;
  partner_id: string;
  month: string;
  amount_cents: number;
  note: string | null;
  paid_at: string;
}
