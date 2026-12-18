import { Head, Link, usePage } from '@inertiajs/react';
import { ChevronRight, Download } from 'lucide-react';
import { ShiftCard } from '@/components/app/shift-card';
import type { Shift } from '@/components/app/shift-card';
import { Badge } from '@/components/ui/badge';
import { formatDate, formatMonth } from '@/lib/format';
import { cn } from '@/lib/utils';
import { index as absences } from '@/routes/absences';
import { pdf as schedulePdf, show as showSchedule } from '@/routes/schedules';
import { edit as volunteerData } from '@/routes/volunteer/profile';

/** Shifts grouped by month, in date order, so the list reads like a calendar. */
function byMonth(shifts: Shift[]): { month: string; shifts: Shift[] }[] {
    const groups = new Map<string, Shift[]>();

    for (const shift of shifts) {
        const key = shift.date.slice(0, 7);
        groups.set(key, [...(groups.get(key) ?? []), shift]);
    }

    return [...groups.entries()].map(([key, items]) => ({
        month: formatMonth(`${key}-01`),
        shifts: items,
    }));
}

type PublishedSchedule = {
    id: number;
    startsOn: string;
    endsOn: string;
    /** The viewer's confirmed shifts in it; 0 means they are not on this one. */
    myShifts: number;
};

export default function MyShifts({
    shifts,
    schedules,
}: {
    shifts: Shift[];
    schedules: PublishedSchedule[];
}) {
    // "Não posso ir" on the 72 h check push lands here with ?recusar={id}.
    const { url } = usePage();
    const declineId = Number(
        new URLSearchParams(url.split('?')[1] ?? '').get('recusar'),
    );

    return (
        <>
            <Head title="A minha escala" />

            <h1 className="font-display text-3xl font-semibold">
                A minha escala
            </h1>

            {shifts.length === 0 ? (
                <section className="mt-4 rounded-3xl border border-dashed bg-card p-6">
                    <h2 className="font-display text-2xl font-semibold">
                        Ainda não tem turnos
                    </h2>
                    <p className="mt-1 text-muted-foreground">
                        Quando a escala for publicada, os seus turnos aparecem
                        aqui por ordem de data.
                    </p>
                    <Link
                        href={`${volunteerData().url}#disponibilidade`}
                        className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
                    >
                        Rever a minha disponibilidade
                    </Link>
                </section>
            ) : (
                <p className="mt-1 text-muted-foreground">
                    Toque num turno para ver o horário, o local e o que pode
                    fazer. Vai faltar vários dias?{' '}
                    <Link
                        href={absences()}
                        className="font-medium text-primary underline underline-offset-4"
                    >
                        Marque uma ausência
                    </Link>
                    .
                </p>
            )}

            {schedules.length > 0 && (
                <section className="mt-6">
                    <h2 className="font-display text-xl font-semibold">
                        Escalas publicadas
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Pode ver todas as escalas da equipa. As que têm turnos
                        seus estão assinaladas.
                    </p>
                    <ul className="mt-3 divide-y overflow-hidden rounded-2xl border bg-card">
                        {schedules.map((schedule) => (
                            <li
                                key={schedule.id}
                                className={cn(
                                    'flex flex-wrap items-stretch border-l-4 sm:flex-nowrap',
                                    schedule.myShifts > 0
                                        ? 'border-l-primary'
                                        : 'border-l-transparent',
                                )}
                            >
                                <Link
                                    href={showSchedule(schedule.id)}
                                    className="group flex min-h-16 flex-1 items-center gap-3 p-4 transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                                >
                                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                        <span
                                            className={cn(
                                                schedule.myShifts > 0
                                                    ? 'font-semibold'
                                                    : 'font-medium',
                                            )}
                                        >
                                            {formatDate(
                                                `${schedule.startsOn}T12:00:00Z`,
                                            )}{' '}
                                            –{' '}
                                            {formatDate(
                                                `${schedule.endsOn}T12:00:00Z`,
                                            )}
                                        </span>
                                        <span>
                                            {schedule.myShifts > 0 ? (
                                                <Badge>
                                                    Está escalado ·{' '}
                                                    {schedule.myShifts === 1
                                                        ? '1 turno'
                                                        : `${schedule.myShifts} turnos`}
                                                </Badge>
                                            ) : (
                                                <Badge variant="outline">
                                                    Sem turnos seus
                                                </Badge>
                                            )}
                                        </span>
                                    </div>
                                    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary">
                                        Ver escala
                                        <ChevronRight
                                            className="size-4 transition-transform group-hover:translate-x-0.5"
                                            aria-hidden="true"
                                        />
                                    </span>
                                </Link>
                                <a
                                    href={schedulePdf(schedule.id).url}
                                    aria-label={`Descarregar PDF da escala de ${formatDate(`${schedule.startsOn}T12:00:00Z`)}`}
                                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 border-t px-4 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground sm:w-auto sm:border-t-0 sm:border-l"
                                >
                                    <Download
                                        className="size-4"
                                        aria-hidden="true"
                                    />
                                    PDF
                                </a>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {byMonth(shifts).map((group) => (
                <section key={group.month} className="mt-6">
                    <h2 className="font-display text-xl font-semibold first-letter:uppercase">
                        {group.month}
                    </h2>
                    <ol className="mt-3 divide-y overflow-hidden rounded-2xl border bg-card">
                        {group.shifts.map((shift) => (
                            <li key={shift.id}>
                                <ShiftCard
                                    shift={shift}
                                    actions
                                    declineOpen={shift.id === declineId}
                                />
                            </li>
                        ))}
                    </ol>
                </section>
            ))}
        </>
    );
}
