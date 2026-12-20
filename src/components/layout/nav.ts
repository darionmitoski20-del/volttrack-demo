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
  Zap,
  TrendingUp,
  Package,
  ClipboardCheck,
  FileStack,
  Ruler,
  Truck,
  Warehouse,
  CalendarClock,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/database.types';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const OWNER_NAV: NavItem[] = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/app/ask', label: 'Ask Volt', icon: Sparkles },
  { to: '/app/employees', label: 'Employees', icon: Users },
  { to: '/app/live-hours', label: 'Live Hours', icon: Zap },
  { to: '/app/schedule', label: 'Schedule', icon: CalendarClock },
  { to: '/app/job-sites', label: 'Job Sites', icon: MapPin },
  { to: '/app/bids', label: 'Bids', icon: FileStack },
  { to: '/app/timesheets', label: 'Timesheets', icon: CalendarCheck },
  { to: '/app/inspections', label: 'Inspections', icon: ClipboardCheck },
  { to: '/app/materials', label: 'Materials', icon: Package },
  { to: '/app/garage', label: 'Garage', icon: Warehouse },
  { to: '/app/vehicles', label: 'Vehicles', icon: Truck },
  { to: '/app/reports', label: 'Reports', icon: BarChart3 },
  { to: '/app/analysis', label: 'Analysis', icon: TrendingUp },
  { to: '/app/chat', label: 'Chat', icon: MessageSquare },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

const EMPLOYEE_NAV: NavItem[] = [
  { to: '/me', label: 'Home', icon: LayoutDashboard, end: true },      // [0]
  { to: '/me/time-entries', label: 'My Hours', icon: Clock },              // [1]
  { to: '/me/timesheets', label: 'Timesheets', icon: CalendarCheck },  // [2]
  { to: '/me/calendar', label: 'Calendar', icon: CalendarDays },       // [3]
  { to: '/me/job-sites', label: 'Job Sites', icon: MapPin },           // [4]
  { to: '/me/chat', label: 'Chat', icon: MessageSquare },              // [5]
  { to: '/me/materials', label: 'Materials', icon: Package },          // [6]
  { to: '/me/stats', label: 'Stats', icon: BarChart2 },                // [7]
  { to: '/me/profile', label: 'Profile', icon: User },                 // [8]
  { to: '/me/inspections', label: 'Inspections', icon: ClipboardCheck }, // [9]
  { to: '/me/bender', label: 'Pipe Bender', icon: Ruler },             // [10]
  { to: '/me/vehicle', label: 'My Van', icon: Truck },                 // [11]
  { to: '/me/ask', label: 'Ask Volt', icon: Sparkles },                // [12]
  { to: '/me/garage', label: 'Garage', icon: Warehouse },              // [13]
  { to: '/me/schedule', label: 'Schedule', icon: CalendarClock },       // [14]
];

export interface NavOptions {
  /** Owner turned Bids off in Settings: hide it from the menu. */
  bidsEnabled?: boolean;
  /** Owner turned Pipe Bender off in Settings: hide it from the menu. */
  benderEnabled?: boolean;
}

export function navFor(role: Role, opts: NavOptions = {}): NavItem[] {
  if (role !== 'owner') {
    return opts.benderEnabled === false ? EMPLOYEE_NAV.filter((i) => i.to !== '/me/bender') : EMPLOYEE_NAV;
  }
  return opts.bidsEnabled === false ? OWNER_NAV.filter((i) => i.to !== '/app/bids') : OWNER_NAV;
}

/** Bottom-nav items for employees (Clock action is rendered separately). */
export function mobileNavFor(role: Role, opts: NavOptions = {}): NavItem[] {
  return navFor(role, opts);
}
