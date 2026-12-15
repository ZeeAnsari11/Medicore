import { Building2, CreditCard, KeyRound, LayoutDashboard, Layers, Settings } from 'lucide-react';

export const platformNavSections = [
  {
    label: 'Platform',
    items: [
      {
        label: 'Dashboard',
        href: '/platform/dashboard',
        icon: LayoutDashboard,
      },
      {
        label: 'Tenants',
        href: '/platform/tenants',
        icon: Building2,
      },
      {
        label: 'Subscriptions',
        href: '/platform/subscriptions',
        icon: CreditCard,
      },
      {
        label: 'Licenses',
        href: '/platform/licenses',
        icon: KeyRound,
      },
      {
        label: 'Plans',
        href: '/platform/plans',
        icon: Layers,
      },
      {
        label: 'Settings',
        href: '/platform/settings',
        icon: Settings,
      },
    ],
  },
];
