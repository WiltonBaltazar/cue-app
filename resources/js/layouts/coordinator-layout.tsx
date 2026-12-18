import {
    ArrowLeftRight,
    BriefcaseBusiness,
    CalendarCheck,
    CalendarDays,
    CalendarOff,
    CalendarRange,
    ChartColumn,
    ClipboardList,
    FileText,
    HandHelping,
    History,
    Grid3x3,
    LayoutGrid,
    Lightbulb,
    Repeat,
    Settings,
    Users,
} from 'lucide-react';
import { usePage } from '@inertiajs/react';
import type { PropsWithChildren } from 'react';
import { AppContent } from '@/components/app-content';
import { AppShell } from '@/components/app-shell';
import { AppSidebar } from '@/components/app-sidebar';
import { AppSidebarHeader } from '@/components/app-sidebar-header';
import { InstallAppPrompt } from '@/components/app/install-app';
import { PushPrompt } from '@/components/app/push-prompt';
import { index as absences } from '@/routes/absences';
import { audit, availability, coverage, dashboard } from '@/routes/coord';
import { create as servingProfile } from '@/routes/coord/serving-profile';
import { index as myShifts } from '@/routes/volunteer/shifts';
import { edit as consent } from '@/routes/coord/consent';
import { index as events } from '@/routes/coord/events';
import { index as registrations } from '@/routes/coord/registrations';
import { index as schedules } from '@/routes/coord/schedules';
import { edit as settings } from '@/routes/coord/settings';
import { index as suggestions } from '@/routes/coord/suggestions';
import { index as swaps } from '@/routes/coord/swaps';
import { index as teamRoles } from '@/routes/coord/team-roles';
import { index as templates } from '@/routes/coord/templates';
import { index as volunteers } from '@/routes/coord/volunteers';
import type { BreadcrumbItem, NavGroup, NavItem } from '@/types';

/**
 * Coordinator navigation, grouped by job: building schedules first, then the calendar
 * they are built from, the team, and settings.
 */
const scheduling: NavItem[] = [
    { title: 'Escalas', href: schedules(), icon: CalendarRange },
    { title: 'Cobertura', href: coverage(), icon: ChartColumn },
    { title: 'Disponibilidade', href: availability(), icon: Grid3x3 },
    { title: 'Trocas', href: swaps(), icon: ArrowLeftRight },
];
const calendar: NavItem[] = [
    { title: 'Eventos', href: events(), icon: CalendarDays },
    { title: 'Actividades recorrentes', href: templates(), icon: Repeat },
];
const team: NavItem[] = [
    { title: 'Voluntários', href: volunteers(), icon: Users },
    { title: 'Cadastros', href: registrations(), icon: ClipboardList },
    { title: 'Funções', href: teamRoles(), icon: BriefcaseBusiness },
    { title: 'Sugestões', href: suggestions(), icon: Lightbulb },
];
const admin: NavItem[] = [
    { title: 'Definições', href: settings(), icon: Settings },
    { title: 'Declaração', href: consent(), icon: FileText },
    { title: 'Auditoria', href: audit(), icon: History },
];

export default function CoordinatorLayout({
    children,
    breadcrumbs = [],
}: PropsWithChildren<{ breadcrumbs?: BreadcrumbItem[] }>) {
    const { auth } = usePage().props;
    // Coordinators who also serve have a volunteer profile and see their own shifts.
    const ownItems: NavItem[] = auth.user?.volunteerStatus
        ? [
              {
                  title: 'A minha escala',
                  href: myShifts(),
                  icon: CalendarCheck,
              },
              { title: 'Ausências', href: absences(), icon: CalendarOff },
          ]
        : [
              {
                  title: 'Também sirvo',
                  href: servingProfile(),
                  icon: HandHelping,
              },
          ];
    // Right after "Painel": what concerns the coordinator personally.
    const groups: NavGroup[] = [
        {
            label: 'Gestão',
            items: [
                { title: 'Painel', href: dashboard(), icon: LayoutGrid },
                ...ownItems,
            ],
        },
        { label: 'Escalar', items: scheduling },
        { label: 'Calendário', items: calendar },
        { label: 'Equipa', items: team },
        { label: 'Configuração', items: admin },
    ];

    return (
        <AppShell variant="sidebar">
            <AppSidebar groups={groups} homeHref={dashboard()} />
            <AppContent variant="sidebar" className="min-w-0 overflow-x-clip">
                <AppSidebarHeader breadcrumbs={breadcrumbs} />
                {children}
                {/* After the page, so the work comes first; they are an offer, not the task. */}
                <div className="mt-auto space-y-4 p-4 empty:hidden lg:max-w-3xl">
                    <InstallAppPrompt />
                    <PushPrompt />
                </div>
            </AppContent>
        </AppShell>
    );
}
