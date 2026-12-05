import {
  Award,
  Banknote,
  Briefcase,
  Building2,
  Car,
  CreditCard,
  Film,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Layers,
  Plane,
  PlusCircle,
  Repeat,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Tag,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  utensils: Utensils,
  'shopping-bag': ShoppingBag,
  car: Car,
  'graduation-cap': GraduationCap,
  zap: Zap,
  film: Film,
  'shopping-cart': ShoppingCart,
  'heart-pulse': HeartPulse,
  sparkles: Sparkles,
  plane: Plane,
  home: Home,
  repeat: Repeat,
  layers: Layers,
  briefcase: Briefcase,
  wallet: Wallet,
  laptop: Laptop,
  'building-2': Building2,
  award: Award,
  gift: Gift,
  'plus-circle': PlusCircle,
  banknote: Banknote,
  smartphone: Smartphone,
  'credit-card': CreditCard,
  landmark: Landmark,
  tag: Tag,
};

export function DynamicIcon({
  name,
  className = 'h-4 w-4',
}: {
  name?: string | null;
  className?: string;
}) {
  const IconComp = (name && ICON_MAP[name]) || Tag;
  return <IconComp className={className} />;
}

export function PaymentMethodIcon({
  name,
  className = 'h-3.5 w-3.5',
}: {
  name?: string | null;
  className?: string;
}) {
  const lower = (name || '').toLowerCase();
  if (lower.includes('cash')) return <Banknote className={className} />;
  if (lower.includes('card')) return <CreditCard className={className} />;
  if (lower.includes('bank')) return <Landmark className={className} />;
  if (
    lower.includes('upi') ||
    lower.includes('gpay') ||
    lower.includes('google') ||
    lower.includes('phonepe') ||
    lower.includes('paytm')
  ) {
    return <Smartphone className={className} />;
  }
  return <Wallet className={className} />;
}
