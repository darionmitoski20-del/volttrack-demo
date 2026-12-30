import {
  LayoutDashboard,
  Users,
  MapPin,
  Clock,
  CalendarCheck,
  CalendarDays,
  BarChart3,
  BarChart2,
  Settings,
  User,
  MessageSquare,
  TrendingUp,
  Package,
  ClipboardCheck,
  FileStack,
  Ruler,
  Truck,
  Warehouse,
  CalendarClock,
  Sparkles,
  UserCheck,
  UsersRound,
  CalendarRange,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/database.types';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Owner side menu heading this item sits under; 'bottom' items sit at the foot of the menu. */
  group?: 'Workspace' | 'Operations' | 'Insights' | 'My crew' | 'Field tools' | 'Account' | 'bottom';
}

const OWNER_NAV: NavItem[] = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true, group: 'Workspace' },
  { to: '/app/schedule', label: 'Schedule', icon: CalendarClock, group: 'Workspace' },
  { to: '/app/live-hours', label: 'Time tracking', icon: Clock, group: 'Workspace' },
  { to: '/app/timesheets', label: 'Timesheets', icon: CalendarCheck, group: 'Workspace' },
  { to: '/app/employees', label: 'Crew', icon: Users, group: 'Workspace' },
  { to: '/app/job-sites', label: 'Job sites', icon: MapPin, group: 'Workspace' },
  { to: '/app/bids', label: 'Bids', icon: FileStack, group: 'Operations' },
  { to: '/app/inspections', label: 'Inspections', icon: ClipboardCheck, group: 'Operations' },
  { to: '/app/materials', label: 'Materials', icon: Package, group: 'Operations' },
  { to: '/app/storage', label: 'Storage', icon: Warehouse, group: 'Operations' },
  { to: '/app/vehicles', label: 'Vehicles', icon: Truck, group: 'Operations' },
  { to: '/app/reports', label: 'Reports', icon: BarChart3, group: 'Insights' },
  { to: '/app/analysis', label: 'Analysis', icon: TrendingUp, group: 'Insights' },
  { to: '/app/ask', label: 'Ask Volt', icon: Sparkles, group: 'Insights' },
  { to: '/app/chat', label: 'Chat', icon: MessageSquare, group: 'bottom' },
  { to: '/app/settings', label: 'Settings', icon: Settings, group: 'bottom' },
];

const EMPLOYEE_NAV: NavItem[] = [
  { to: '/me', label: 'Home', icon: LayoutDashboard, end: true, group: 'Workspace' },      // [0]
  { to: '/me/time-entries', label: 'My hours', icon: Clock, group: 'Workspace' },              // [1]
  { to: '/me/timesheets', label: 'Timesheets', icon: CalendarCheck, group: 'Workspace' },  // [2]
  { to: '/me/calendar', label: 'Calendar', icon: CalendarDays, group: 'Workspace' },       // [3]
  { to: '/me/job-sites', label: 'Job sites', icon: MapPin, group: 'Workspace' },           // [4]
  { to: '/me/chat', label: 'Chat', icon: MessageSquare, group: 'Workspace' },              // [5]
  { to: '/me/materials', label: 'Materials', icon: Package, group: 'Field tools' },          // [6]
  { to: '/me/stats', label: 'Stats', icon: BarChart2, group: 'Account' },                // [7]
  { to: '/me/profile', label: 'Profile', icon: User, group: 'Account' },                 // [8]
  { to: '/me/inspections', label: 'Inspections', icon: ClipboardCheck, group: 'Field tools' }, // [9]
  { to: '/me/bender', label: 'Pipe Bender', icon: Ruler, group: 'Field tools' },             // [10]
  { to: '/me/vehicle', label: 'My van', icon: Truck, group: 'Field tools' },                 // [11]
  { to: '/me/ask', label: 'Ask Volt', icon: Sparkles, group: 'Field tools' },                // [12]
  { to: '/me/storage', label: 'Storage', icon: Warehouse, group: 'Field tools' },              // [13]
  { to: '/me/schedule', label: 'Schedule', icon: CalendarClock, group: 'Workspace' },       // [14]
];

/** What a manager gets on top of his own pages, by what the owner lets him do. */
const MANAGER_NAV: (NavItem & { perm?: string })[] = [
  { to: '/me/crew', label: 'My crew', icon: UsersRound, group: 'My crew', end: true },
  { to: '/me/crew/hours', label: 'Approve hours', icon: UserCheck, group: 'My crew', perm: 'hours' },
  { to: '/me/crew/schedule', label: 'Plan schedule', icon: CalendarRange, group: 'My crew', perm: 'schedule' },
];

export interface NavOptions {
  /** A manager's rights; leave out for a worker who is not a manager. */
  managerPerms?: string[] | null;
  /** Owner turned Bids off in Settings: hide it from the menu. */
  bidsEnabled?: boolean;
  /** Owner turned Pipe Bender off in Settings: hide it from the menu. */
  benderEnabled?: boolean;
}

export function navFor(role: Role, opts: NavOptions = {}): NavItem[] {
  if (role !== 'owner') {
    const own = opts.benderEnabled === false ? EMPLOYEE_NAV.filter((i) => i.to !== '/me/bender') : EMPLOYEE_NAV;
    const perms = opts.managerPerms;
    return perms ? [...own, ...MANAGER_NAV.filter((i) => !i.perm || perms.includes(i.perm))] : own;
  }
  return opts.bidsEnabled === false ? OWNER_NAV.filter((i) => i.to !== '/app/bids') : OWNER_NAV;
}

/** Bottom-nav items for employees (Clock action is rendered separately). */
export function mobileNavFor(role: Role, opts: NavOptions = {}): NavItem[] {
  return navFor(role, opts);
}
