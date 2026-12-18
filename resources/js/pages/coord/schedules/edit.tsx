import { Head, Link, router } from '@inertiajs/react';
import {
    ArrowDown,
    FileDown,
    Lock,
    LockOpen,
    RefreshCw,
    Send,
    Shuffle,
    TriangleAlert,
    Undo2,
    UserMinus,
    UserPlus,
    UserRoundPen,
    X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { AssignDialog } from '@/components/app/assign-dialog';
import type { AssignTarget } from '@/components/app/assign-dialog';
import { ConfirmDialog } from '@/components/app/confirm-dialog';
import { SchedulePeople } from '@/components/app/schedule-people';
import type { PersonShift } from '@/components/app/schedule-people';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
    formatDate,
    formatDateTime,
    formatShortDate,
    formatTime,
} from '@/lib/format';
import { cn } from '@/lib/utils';
import {
    destroy as removeAssignment,
    store as storeAssignment,
} from '@/routes/coord/assignments';
import { index as eventsIndex } from '@/routes/coord/events';
import {
    bulkAssignments,
    generate,
    generateEvent,
    index,
    pdf,
    publish,
    sendChanges,
    unpublish,
} from '@/routes/coord/schedules';
import { index as templatesIndex } from '@/routes/coord/templates';

type AssignmentCell = {
    id: number;
    volunteerId: number;
    name: string;
    lockVersion: number;
    source: string;
    locked: boolean;
    overrideNote: string | null;
    conflict: boolean;
};

type PositionRow = {
    id: number;
    role: string;
    quantity: number;
    minLevel: string | null;
    assignments: AssignmentCell[];
};

type EventRow = {
    id: number;
    name: string;
    date: string;
    startTime: string;
    arrivalTime: string;
    cancelled: boolean;
    upcoming: boolean;
    positions: PositionRow[];
};

type BulkAction = 'remove' | 'replace' | 'lock' | 'unlock';

type Gap = {
    positionId: number;
    label: string;
    missing: number;
    suggestions: { volunteerId: number; name: string; reasons: string[] }[];
};

type Filter = 'all' | 'gaps' | 'conflicts' | 'exceptions';
type View = 'events' | 'people';

type Props = {
    schedule: {
        id: number;
        eventName: string | null;
        startsOn: string;
        endsOn: string;
        status: 'draft' | 'published';
        statusLabel: string;
        publishedAt: string | null;
        publishedBy: string | null;
        generatedAt: string | null;
        pendingChanges: number;
        changesSendAt: string | null;
        unpublishBlockedReason: string | null;
        unpublishUntil: string | null;
    };
    events: EventRow[];
    gaps: Gap[];
    volunteersToNotify: number;
    team: { id: number; name: string }[];
};

function eventLabel(event: EventRow, position: PositionRow): string {
    return `${formatShortDate(`${event.date}T12:00:00Z`)} · ${event.name} ${event.startTime} · ${position.role}${position.minLevel ? ` (mín. ${position.minLevel.toLowerCase()})` : ''}`;
}

function missingIn(position: PositionRow): number {
    return Math.max(0, position.quantity - position.assignments.length);
}

function plural(count: number, one: string, many: string): string {
    return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

/** "há 5 min", "há 2 h", or the date when it was longer ago. */
function ago(iso: string): string {
    const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);

    if (minutes < 1) {
        return 'agora mesmo';
    }

    if (minutes < 60) {
        return `há ${minutes} min`;
    }

    if (minutes < 24 * 60) {
        return `há ${Math.round(minutes / 60)} h`;
    }

    return `a ${formatDateTime(iso)}`;
}

/**
 * Schedule editor (US3, FR-013, FR-030). Opens on a summary of what is wrong (gaps,
 * conflicts, exceptions) that filters the events below; a sticky footer says whether it is
 * ready to publish. Each person row is one line on every screen size, with its actions in a
 * column at the end. "Por pessoa" shows how the load is spread.
 */
export default function ScheduleEdit({
    schedule,
    events,
    gaps,
    volunteersToNotify,
    team,
}: Props) {
    const [target, setTarget] = useState<AssignTarget | null>(null);
    const [filter, setFilter] = useState<Filter>('all');
    const [view, setView] = useState<View>('events');
    const [busy, setBusy] = useState<
        'generate' | 'publish' | 'unpublish' | 'send' | null
    >(null);
    const [openNotes, setOpenNotes] = useState<Record<number, boolean>>({});
    const published = schedule.status === 'published';

    const active = events.filter((event) => !event.cancelled);
    const positions = active.flatMap((event) => event.positions);
    const assignments = positions.flatMap((position) => position.assignments);
    const required = positions.reduce((sum, p) => sum + p.quantity, 0);
    const filled = positions.reduce(
        (sum, p) => sum + Math.min(p.quantity, p.assignments.length),
        0,
    );
    const gapCount = positions.reduce((sum, p) => sum + missingIn(p), 0);
    const conflictCount = assignments.filter((a) => a.conflict).length;
    const exceptionCount = assignments.filter((a) => a.overrideNote).length;

    // Live gaps, with the generator's nearest candidates where it left some.
    const suggestionsByPosition = new Map(
        gaps.map((gap) => [gap.positionId, gap.suggestions]),
    );
    const liveGaps = active.flatMap((event) =>
        event.positions
            .filter((position) => missingIn(position) > 0)
            .map((position) => ({
                event,
                position,
                missing: missingIn(position),
                suggestions: suggestionsByPosition.get(position.id) ?? [],
            })),
    );

    const matches = (position: PositionRow): boolean => {
        switch (filter) {
            case 'gaps':
                return missingIn(position) > 0;
            case 'conflicts':
                return position.assignments.some((a) => a.conflict);
            case 'exceptions':
                return position.assignments.some((a) => a.overrideNote);
            default:
                return true;
        }
    };
    const visibleEvents = events
        .map((event) => ({
            event,
            positions:
                filter === 'all' || event.cancelled
                    ? event.positions
                    : event.positions.filter(matches),
        }))
        .filter(
            ({ event, positions }) =>
                filter === 'all' || (!event.cancelled && positions.length > 0),
        );

    // Selected assignment id → the lock version the editor last saw.
    const [selected, setSelected] = useState<Record<number, number>>({});
    const [bulkError, setBulkError] = useState<string | undefined>();
    const [bulkProcessing, setBulkProcessing] = useState(false);
    const selectedIds = Object.keys(selected).map(Number);
    const selectedPeople = new Set(
        assignments
            .filter((assignment) => assignment.id in selected)
            .map((assignment) => assignment.volunteerId),
    ).size;

    const toggle = (cells: AssignmentCell[], on: boolean) =>
        setSelected((current) => {
            const next = { ...current };

            for (const cell of cells) {
                if (on) {
                    next[cell.id] = cell.lockVersion;
                } else {
                    delete next[cell.id];
                }
            }

            return next;
        });

    const eventAssignments = (event: EventRow) =>
        event.positions.flatMap((position) => position.assignments);
    const eventMissing = (event: EventRow) =>
        event.positions.reduce((sum, p) => sum + missingIn(p), 0);

    const scrollToEvent = (eventId: number) => {
        setView('events');
        setFilter('all');
        // After the list re-renders with every event.
        requestAnimationFrame(() =>
            document
                .getElementById(`evento-${eventId}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
        );
    };

    // Links such as "#evento-12" from an event or the coverage page land on that event.
    useEffect(() => {
        const id = window.location.hash.slice(1);

        if (id) {
            document.getElementById(id)?.scrollIntoView({ block: 'start' });
        }
    }, []);

    const run = (
        kind: NonNullable<typeof busy>,
        url: string,
        preserveScroll = true,
    ) =>
        router.post(
            url,
            {},
            {
                preserveScroll,
                onStart: () => setBusy(kind),
                onFinish: () => setBusy(null),
            },
        );

    const bulk = (action: BulkAction) =>
        router.post(
            bulkAssignments(schedule.id).url,
            {
                action,
                assignments: Object.entries(selected).map(
                    ([id, lockVersion]) => ({
                        id: Number(id),
                        lock_version: lockVersion,
                    }),
                ),
            },
            {
                preserveScroll: true,
                onStart: () => setBulkProcessing(true),
                onFinish: () => setBulkProcessing(false),
                onSuccess: () => {
                    setSelected({});
                    setBulkError(undefined);
                },
                onError: (errors) =>
                    setBulkError(
                        errors.lock_version ??
                            errors.assignments ??
                            Object.values(errors)[0],
                    ),
            },
        );

    const remove = (assignment: AssignmentCell) =>
        router.delete(removeAssignment(assignment.id).url, {
            data: { lock_version: assignment.lockVersion },
            preserveScroll: true,
        });

    const assignSuggested = (positionId: number, volunteerId: number) =>
        router.post(
            storeAssignment().url,
            { position_id: positionId, volunteer_id: volunteerId },
            { preserveScroll: true },
        );

    const removeButton = (assignment: AssignmentCell) => {
        const button = (
            <Button
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={`Retirar ${assignment.name}`}
                onClick={published ? undefined : () => remove(assignment)}
            >
                <UserMinus className="size-4" aria-hidden="true" />
            </Button>
        );

        // In a draft nobody has been told: one tap, with "Desfazer" in the toast.
        if (!published) {
            return button;
        }

        return (
            <ConfirmDialog
                title={`Retirar ${assignment.name}?`}
                description={`${assignment.name} é avisado com as próximas alterações enviadas.`}
                confirmLabel="Retirar"
                destructive
                onConfirm={() => remove(assignment)}
            >
                {button}
            </ConfirmDialog>
        );
    };

    const renderAssignment = (
        event: EventRow,
        position: PositionRow,
        assignment: AssignmentCell,
    ) => (
        <li key={assignment.id} className="py-0.5">
            <div className="flex items-center gap-2">
                {!event.cancelled && (
                    <Checkbox
                        className="size-5"
                        checked={assignment.id in selected}
                        onCheckedChange={(checked) =>
                            toggle([assignment], checked === true)
                        }
                        aria-label={`Seleccionar ${assignment.name}`}
                    />
                )}
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span
                        className={cn(
                            'text-sm',
                            assignment.conflict &&
                                'text-amber-800 dark:text-amber-300',
                        )}
                    >
                        {assignment.name}
                    </span>
                    {assignment.locked && (
                        <Badge
                            variant="outline"
                            title="Fixa: mantém-se quando gerar de novo"
                        >
                            <Lock aria-hidden="true" />
                            Fixa
                        </Badge>
                    )}
                    {assignment.conflict && (
                        <Badge
                            variant="outline"
                            className="border-amber-400 text-amber-800 dark:text-amber-300"
                        >
                            <TriangleAlert aria-hidden="true" />
                            Conflito de disponibilidade
                        </Badge>
                    )}
                    {assignment.overrideNote && (
                        <button
                            type="button"
                            aria-expanded={openNotes[assignment.id] === true}
                            aria-controls={`nota-${assignment.id}`}
                            onClick={() =>
                                setOpenNotes((current) => ({
                                    ...current,
                                    [assignment.id]: !current[assignment.id],
                                }))
                            }
                            className="inline-flex min-h-7 items-center rounded-md border px-2 text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                            Excepção
                            <span className="sr-only">: ver a nota</span>
                        </button>
                    )}
                </div>
                {!event.cancelled && (
                    <div className="flex shrink-0 items-center">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="size-11"
                            aria-label={`Substituir ${assignment.name}`}
                            onClick={() =>
                                setTarget({
                                    positionId: position.id,
                                    label: eventLabel(event, position),
                                    replacing: {
                                        id: assignment.id,
                                        name: assignment.name,
                                        lockVersion: assignment.lockVersion,
                                    },
                                })
                            }
                        >
                            <UserRoundPen
                                className="size-4"
                                aria-hidden="true"
                            />
                        </Button>
                        {removeButton(assignment)}
                    </div>
                )}
            </div>
            {assignment.overrideNote && openNotes[assignment.id] && (
                <p
                    id={`nota-${assignment.id}`}
                    className="mt-1 ml-7 rounded-md bg-muted px-3 py-2 text-sm"
                >
                    {assignment.overrideNote}
                </p>
            )}
        </li>
    );

    const renderPosition = (event: EventRow, position: PositionRow) => {
        const missing = missingIn(position);

        return (
            <div
                key={position.id}
                id={`posicao-${position.id}`}
                className="grid scroll-mt-28 gap-2 p-3 md:grid-cols-[14rem_1fr] md:gap-4"
            >
                <p className="text-sm font-medium">
                    {position.role}
                    <span className="block font-normal text-muted-foreground tabular-nums">
                        {position.assignments.length}/{position.quantity}
                        {position.minLevel &&
                            ` · mín. ${position.minLevel.toLowerCase()}`}
                    </span>
                </p>
                <div className="space-y-1">
                    <ul>
                        {position.assignments.map((assignment) =>
                            renderAssignment(event, position, assignment),
                        )}
                    </ul>
                    {missing > 0 && !event.cancelled && (
                        <Button
                            variant="outline"
                            className="min-h-11 border-dashed border-red-400 text-red-700 dark:text-red-400"
                            onClick={() =>
                                setTarget({
                                    positionId: position.id,
                                    label: eventLabel(event, position),
                                    replacing: null,
                                })
                            }
                        >
                            <UserPlus aria-hidden="true" />
                            {plural(missing, 'por preencher', 'por preencher')}
                        </Button>
                    )}
                </div>
            </div>
        );
    };

    const publishDescription = [
        `${volunteersToNotify} voluntários serão notificados e passam a ver os seus turnos.`,
        gapCount > 0
            ? `Ainda há ${plural(gapCount, 'lugar por preencher', 'lugares por preencher')}.`
            : null,
        conflictCount > 0
            ? `${plural(conflictCount, 'pessoa tem', 'pessoas têm')} conflito de disponibilidade.`
            : null,
        'Nos primeiros 30 minutos ainda pode voltar a rascunho.',
    ]
        .filter(Boolean)
        .join(' ');

    const filterOptions: { value: Filter; label: string; count: number }[] = [
        { value: 'all', label: 'Todos os eventos', count: active.length },
        { value: 'gaps', label: 'Lugares por preencher', count: gapCount },
        { value: 'conflicts', label: 'Conflitos', count: conflictCount },
        { value: 'exceptions', label: 'Excepções', count: exceptionCount },
    ];

    return (
        <>
            <Head title="Editar escala" />

            <div className="space-y-5 p-4 pb-28">
                <header className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                        <h1 className="text-2xl font-semibold">
                            {schedule.eventName !== null ? (
                                <>
                                    Escala · {schedule.eventName},{' '}
                                    {formatDate(
                                        `${schedule.startsOn}T12:00:00Z`,
                                    )}
                                </>
                            ) : (
                                <>
                                    Escala{' '}
                                    {formatDate(
                                        `${schedule.startsOn}T12:00:00Z`,
                                    )}{' '}
                                    –{' '}
                                    {formatDate(`${schedule.endsOn}T12:00:00Z`)}
                                </>
                            )}
                        </h1>
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                            <Badge
                                variant={published ? 'default' : 'secondary'}
                            >
                                {schedule.statusLabel}
                            </Badge>
                            {published && schedule.publishedAt ? (
                                <span>
                                    Publicada a{' '}
                                    {formatDateTime(schedule.publishedAt)}
                                    {schedule.publishedBy &&
                                        ` por ${schedule.publishedBy}`}
                                </span>
                            ) : schedule.generatedAt ? (
                                <span>
                                    Proposta gerada {ago(schedule.generatedAt)}
                                </span>
                            ) : (
                                <span>Preenchida à mão</span>
                            )}
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" asChild className="min-h-11">
                            <a href={pdf(schedule.id).url}>
                                <FileDown aria-hidden="true" />
                                PDF
                            </a>
                        </Button>
                        {!published && (
                            <ConfirmDialog
                                title="Gerar de novo?"
                                description="As atribuições automáticas são refeitas, com outras pessoas sempre que for justo. As fixas (as que alterou à mão ou fixou) mantêm-se."
                                confirmLabel="Gerar"
                                onConfirm={() =>
                                    run('generate', generate(schedule.id).url)
                                }
                            >
                                <Button
                                    variant="outline"
                                    className="min-h-11"
                                    disabled={busy !== null}
                                >
                                    {busy === 'generate' ? (
                                        <Spinner />
                                    ) : (
                                        <RefreshCw aria-hidden="true" />
                                    )}
                                    Gerar de novo
                                </Button>
                            </ConfirmDialog>
                        )}
                        {published &&
                            schedule.unpublishBlockedReason === null && (
                                <ConfirmDialog
                                    title="Voltar a rascunho?"
                                    description={`Os ${volunteersToNotify} voluntários desta escala são avisados de que está em revisão e deixam de ver os turnos como confirmados. Quando publicar de novo, são notificados outra vez.`}
                                    confirmLabel="Voltar a rascunho"
                                    onConfirm={() =>
                                        run(
                                            'unpublish',
                                            unpublish(schedule.id).url,
                                        )
                                    }
                                >
                                    <Button
                                        variant="outline"
                                        className="min-h-11"
                                        disabled={busy !== null}
                                    >
                                        {busy === 'unpublish' ? (
                                            <Spinner />
                                        ) : (
                                            <Undo2 aria-hidden="true" />
                                        )}
                                        Voltar a rascunho
                                    </Button>
                                </ConfirmDialog>
                            )}
                    </div>
                </header>

                {published &&
                    schedule.unpublishBlockedReason === null &&
                    schedule.unpublishUntil && (
                        <p className="text-sm text-muted-foreground">
                            Publicou por engano? Pode voltar a rascunho até às{' '}
                            {formatTime(schedule.unpublishUntil)}.
                        </p>
                    )}

                {published && schedule.pendingChanges > 0 && (
                    <section
                        aria-label="Alterações por enviar"
                        className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/40 bg-primary/5 p-3"
                    >
                        <p className="mr-auto text-sm">
                            <span className="font-medium">
                                {plural(
                                    schedule.pendingChanges,
                                    'alteração por enviar',
                                    'alterações por enviar',
                                )}
                                .
                            </span>{' '}
                            {schedule.changesSendAt &&
                                `Os voluntários recebem-nas às ${formatTime(schedule.changesSendAt)}, ou já, se enviar agora.`}
                        </p>
                        <Button
                            className="min-h-11"
                            disabled={busy !== null}
                            onClick={() =>
                                run('send', sendChanges(schedule.id).url)
                            }
                        >
                            {busy === 'send' ? (
                                <Spinner />
                            ) : (
                                <Send aria-hidden="true" />
                            )}
                            Enviar agora
                        </Button>
                    </section>
                )}

                {events.length === 0 ? (
                    <div className="space-y-3 rounded-lg border p-6 text-center">
                        <p className="font-medium">
                            Não há eventos neste período.
                        </p>
                        <p className="text-sm text-muted-foreground">
                            A escala junta os eventos das datas escolhidas.
                            Active uma actividade recorrente ou crie um evento
                            nestas datas, e depois gere a escala de novo.
                        </p>
                        <div className="flex flex-wrap justify-center gap-2">
                            <Button
                                asChild
                                variant="outline"
                                className="min-h-11"
                            >
                                <Link href={templatesIndex()}>
                                    Actividades recorrentes
                                </Link>
                            </Button>
                            <Button
                                asChild
                                variant="outline"
                                className="min-h-11"
                            >
                                <Link href={eventsIndex()}>Eventos</Link>
                            </Button>
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <ToggleGroup
                                type="single"
                                variant="outline"
                                value={view}
                                onValueChange={(value) =>
                                    value && setView(value as View)
                                }
                                aria-label="Vista"
                            >
                                <ToggleGroupItem
                                    value="events"
                                    className="min-h-11 px-4"
                                >
                                    Por evento
                                </ToggleGroupItem>
                                <ToggleGroupItem
                                    value="people"
                                    className="min-h-11 px-4"
                                >
                                    Por pessoa
                                </ToggleGroupItem>
                            </ToggleGroup>
                            <p className="text-sm text-muted-foreground tabular-nums">
                                {filled} de {required} lugares preenchidos
                            </p>
                        </div>

                        {view === 'people' ? (
                            <SchedulePeople
                                team={team}
                                shiftsByVolunteer={shiftsByVolunteer(active)}
                                namesByVolunteer={
                                    new Map(
                                        assignments.map((a) => [
                                            a.volunteerId,
                                            a.name,
                                        ]),
                                    )
                                }
                                onOpenEvent={scrollToEvent}
                            />
                        ) : (
                            <>
                                <fieldset className="flex flex-wrap gap-2">
                                    <legend className="sr-only">Mostrar</legend>
                                    {filterOptions.map((option) => (
                                        <button
                                            key={option.value}
                                            type="button"
                                            aria-pressed={
                                                filter === option.value
                                            }
                                            disabled={
                                                option.value !== 'all' &&
                                                option.count === 0
                                            }
                                            onClick={() =>
                                                setFilter(option.value)
                                            }
                                            className={cn(
                                                'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50',
                                                filter === option.value
                                                    ? 'border-foreground bg-foreground text-background'
                                                    : 'hover:bg-muted',
                                                option.value === 'gaps' &&
                                                    option.count > 0 &&
                                                    filter !== option.value &&
                                                    'border-red-300 text-red-700 dark:border-red-800 dark:text-red-400',
                                                option.value === 'conflicts' &&
                                                    option.count > 0 &&
                                                    filter !== option.value &&
                                                    'border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300',
                                            )}
                                        >
                                            {option.label}
                                            <span className="tabular-nums">
                                                {option.count}
                                            </span>
                                        </button>
                                    ))}
                                </fieldset>

                                {filter === 'gaps' && liveGaps.length > 0 && (
                                    <section
                                        aria-labelledby="gaps-title"
                                        className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-4 dark:border-red-800 dark:bg-red-950/40"
                                    >
                                        <h2
                                            id="gaps-title"
                                            className="font-medium"
                                        >
                                            {plural(
                                                gapCount,
                                                'lugar por preencher',
                                                'lugares por preencher',
                                            )}
                                        </h2>
                                        <ul className="divide-y divide-red-200 dark:divide-red-900">
                                            {liveGaps.map((gap) => (
                                                <li
                                                    key={gap.position.id}
                                                    className="space-y-2 py-3 first:pt-0 last:pb-0"
                                                >
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <a
                                                            href={`#posicao-${gap.position.id}`}
                                                            className="mr-auto text-sm font-medium underline-offset-4 first-letter:uppercase hover:underline"
                                                        >
                                                            {eventLabel(
                                                                gap.event,
                                                                gap.position,
                                                            )}{' '}
                                                            <span className="font-normal">
                                                                — faltam{' '}
                                                                {gap.missing}
                                                            </span>
                                                        </a>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="min-h-11 bg-background"
                                                            onClick={() =>
                                                                setTarget({
                                                                    positionId:
                                                                        gap
                                                                            .position
                                                                            .id,
                                                                    label: eventLabel(
                                                                        gap.event,
                                                                        gap.position,
                                                                    ),
                                                                    replacing:
                                                                        null,
                                                                })
                                                            }
                                                        >
                                                            <UserPlus aria-hidden="true" />
                                                            Escolher
                                                        </Button>
                                                    </div>
                                                    {gap.suggestions.length >
                                                        0 && (
                                                        <ul className="flex flex-wrap gap-2">
                                                            {gap.suggestions.map(
                                                                (
                                                                    suggestion,
                                                                ) => (
                                                                    <li
                                                                        key={
                                                                            suggestion.volunteerId
                                                                        }
                                                                    >
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                assignSuggested(
                                                                                    gap
                                                                                        .position
                                                                                        .id,
                                                                                    suggestion.volunteerId,
                                                                                )
                                                                            }
                                                                            className="min-h-11 rounded-md border bg-background px-3 py-1 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                                                        >
                                                                            <span className="font-medium">
                                                                                Escalar{' '}
                                                                                {
                                                                                    suggestion.name
                                                                                }
                                                                            </span>
                                                                            {suggestion
                                                                                .reasons
                                                                                .length >
                                                                                0 && (
                                                                                <span className="block text-xs text-muted-foreground">
                                                                                    {suggestion.reasons
                                                                                        .join(
                                                                                            ', ',
                                                                                        )
                                                                                        .toLowerCase()}
                                                                                </span>
                                                                            )}
                                                                        </button>
                                                                    </li>
                                                                ),
                                                            )}
                                                        </ul>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                )}

                                {filter === 'all' && events.length > 3 && (
                                    <nav
                                        aria-label="Saltar para o evento"
                                        className="sticky top-0 z-10 -mx-4 overflow-x-auto border-y bg-background/95 px-4 py-2 backdrop-blur"
                                    >
                                        <ul className="flex gap-1.5">
                                            {events.map((event) => (
                                                <li key={event.id}>
                                                    <a
                                                        href={`#evento-${event.id}`}
                                                        className={cn(
                                                            'inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2.5 text-sm whitespace-nowrap hover:bg-muted',
                                                            event.cancelled &&
                                                                'text-muted-foreground line-through',
                                                        )}
                                                    >
                                                        <span className="first-letter:uppercase">
                                                            {formatShortDate(
                                                                `${event.date}T12:00:00Z`,
                                                            )}
                                                        </span>
                                                        <span className="text-muted-foreground">
                                                            {event.startTime}
                                                        </span>
                                                        {!event.cancelled &&
                                                            eventMissing(
                                                                event,
                                                            ) > 0 && (
                                                                <span className="rounded-full bg-red-100 px-1.5 text-xs font-medium text-red-800 tabular-nums dark:bg-red-950 dark:text-red-300">
                                                                    {eventMissing(
                                                                        event,
                                                                    )}
                                                                    <span className="sr-only">
                                                                        {' '}
                                                                        por
                                                                        preencher
                                                                    </span>
                                                                </span>
                                                            )}
                                                    </a>
                                                </li>
                                            ))}
                                        </ul>
                                    </nav>
                                )}

                                {visibleEvents.length === 0 && (
                                    <p className="rounded-lg border p-6 text-center text-muted-foreground">
                                        Nada a mostrar com este filtro.
                                    </p>
                                )}

                                <ol className="space-y-4">
                                    {visibleEvents.map(
                                        ({ event, positions: shown }) => (
                                            <li
                                                key={event.id}
                                                id={`evento-${event.id}`}
                                                className={cn(
                                                    'scroll-mt-16 overflow-hidden rounded-lg border',
                                                    event.cancelled &&
                                                        'opacity-60',
                                                )}
                                            >
                                                <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 p-3">
                                                    <h2 className="flex flex-1 flex-wrap items-center gap-2 font-medium">
                                                        {!event.cancelled &&
                                                            eventAssignments(
                                                                event,
                                                            ).length > 0 && (
                                                                <Checkbox
                                                                    className="size-5"
                                                                    checked={
                                                                        eventAssignments(
                                                                            event,
                                                                        ).every(
                                                                            (
                                                                                a,
                                                                            ) =>
                                                                                a.id in
                                                                                selected,
                                                                        )
                                                                            ? true
                                                                            : eventAssignments(
                                                                                    event,
                                                                                ).some(
                                                                                    (
                                                                                        a,
                                                                                    ) =>
                                                                                        a.id in
                                                                                        selected,
                                                                                )
                                                                              ? 'indeterminate'
                                                                              : false
                                                                    }
                                                                    onCheckedChange={(
                                                                        checked,
                                                                    ) =>
                                                                        toggle(
                                                                            eventAssignments(
                                                                                event,
                                                                            ),
                                                                            checked ===
                                                                                true,
                                                                        )
                                                                    }
                                                                    aria-label={`Seleccionar todos em ${event.name}`}
                                                                />
                                                            )}
                                                        <span className="first-letter:uppercase">
                                                            {formatShortDate(
                                                                `${event.date}T12:00:00Z`,
                                                            )}
                                                        </span>
                                                        · {event.name}
                                                        <span className="text-sm font-normal text-muted-foreground">
                                                            chegada{' '}
                                                            {event.arrivalTime},
                                                            início{' '}
                                                            {event.startTime}
                                                        </span>
                                                        {event.cancelled && (
                                                            <Badge variant="secondary">
                                                                Cancelado
                                                            </Badge>
                                                        )}
                                                        {!event.cancelled &&
                                                            eventMissing(
                                                                event,
                                                            ) === 0 && (
                                                                <Badge variant="secondary">
                                                                    Completo
                                                                </Badge>
                                                            )}
                                                    </h2>
                                                    {!event.cancelled &&
                                                        event.upcoming &&
                                                        (!published ||
                                                            eventMissing(
                                                                event,
                                                            ) > 0) && (
                                                            <ConfirmDialog
                                                                title="Gerar este evento?"
                                                                description={
                                                                    published
                                                                        ? `Os lugares vazios de ${event.name} são preenchidos; as pessoas escolhidas são avisadas com as próximas alterações. Quem já está escalado mantém-se.`
                                                                        : `As atribuições automáticas de ${event.name} são refeitas. As fixas mantêm-se. O resto da escala não muda.`
                                                                }
                                                                confirmLabel="Gerar"
                                                                onConfirm={() =>
                                                                    router.post(
                                                                        generateEvent(
                                                                            {
                                                                                schedule:
                                                                                    schedule.id,
                                                                                event: event.id,
                                                                            },
                                                                        ).url,
                                                                        {},
                                                                        {
                                                                            preserveScroll: true,
                                                                        },
                                                                    )
                                                                }
                                                            >
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="min-h-11"
                                                                >
                                                                    <RefreshCw aria-hidden="true" />
                                                                    Gerar este
                                                                    evento
                                                                </Button>
                                                            </ConfirmDialog>
                                                        )}
                                                </div>
                                                <div className="divide-y">
                                                    {shown.map((position) =>
                                                        renderPosition(
                                                            event,
                                                            position,
                                                        ),
                                                    )}
                                                </div>
                                            </li>
                                        ),
                                    )}
                                </ol>
                            </>
                        )}
                    </>
                )}
            </div>

            {selectedIds.length > 0 ? (
                <section
                    aria-label="Acções sobre as atribuições seleccionadas"
                    className="sticky bottom-0 z-20 space-y-2 border-t bg-background/95 p-3 shadow-lg backdrop-blur"
                >
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="mr-auto font-medium">
                            {selectedIds.length === 1
                                ? '1 seleccionada'
                                : `${selectedIds.length} seleccionadas`}
                        </span>
                        <ConfirmDialog
                            title="Substituir automaticamente?"
                            description={`A escala escolhe outra pessoa para ${selectedIds.length === 1 ? 'este lugar' : `estes ${selectedIds.length} lugares`}; quem sai não volta ao mesmo evento.${published ? ` ${selectedPeople} voluntários que saem e os que entram são avisados com as próximas alterações.` : ''}`}
                            confirmLabel="Substituir"
                            processing={bulkProcessing}
                            onConfirm={() => bulk('replace')}
                        >
                            <Button
                                variant="outline"
                                className="min-h-11"
                                disabled={bulkProcessing}
                            >
                                <Shuffle aria-hidden="true" />
                                Substituir automaticamente
                            </Button>
                        </ConfirmDialog>
                        <Button
                            variant="outline"
                            className="min-h-11"
                            disabled={bulkProcessing}
                            onClick={() => bulk('lock')}
                        >
                            <Lock aria-hidden="true" />
                            Fixar
                        </Button>
                        <Button
                            variant="outline"
                            className="min-h-11"
                            disabled={bulkProcessing}
                            onClick={() => bulk('unlock')}
                        >
                            <LockOpen aria-hidden="true" />
                            Desafixar
                        </Button>
                        <ConfirmDialog
                            title={
                                selectedIds.length === 1
                                    ? 'Retirar 1 atribuição?'
                                    : `Retirar ${selectedIds.length} atribuições?`
                            }
                            description={
                                published
                                    ? `${selectedPeople} voluntários são avisados com as próximas alterações de que perderam o turno.`
                                    : 'A escala ainda não foi publicada; ninguém é notificado.'
                            }
                            confirmLabel="Retirar"
                            destructive
                            processing={bulkProcessing}
                            onConfirm={() => bulk('remove')}
                        >
                            <Button
                                variant="destructive"
                                className="min-h-11"
                                disabled={bulkProcessing}
                            >
                                <UserMinus aria-hidden="true" />
                                Retirar
                            </Button>
                        </ConfirmDialog>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="size-11"
                            aria-label="Limpar selecção"
                            onClick={() => {
                                setSelected({});
                                setBulkError(undefined);
                            }}
                        >
                            <X aria-hidden="true" />
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Fixar: a pessoa mantém-se no lugar quando gerar de novo.
                    </p>
                    {bulkError && (
                        <p role="alert" className="text-sm text-destructive">
                            {bulkError}
                        </p>
                    )}
                </section>
            ) : (
                !published &&
                events.length > 0 && (
                    <section
                        aria-label="Pronta a publicar?"
                        className="sticky bottom-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-background/95 p-3 shadow-lg backdrop-blur"
                    >
                        <p className="mr-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                            <span className="font-medium tabular-nums">
                                {filled}/{required} preenchidos
                            </span>
                            {gapCount > 0 ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setView('events');
                                        setFilter('gaps');
                                        window.scrollTo({
                                            top: 0,
                                            behavior: 'smooth',
                                        });
                                    }}
                                    className="inline-flex min-h-9 items-center gap-1 font-medium text-red-700 underline-offset-4 hover:underline dark:text-red-400"
                                >
                                    <ArrowDown
                                        className="size-3.5 rotate-180"
                                        aria-hidden="true"
                                    />
                                    {plural(
                                        gapCount,
                                        'lugar por preencher',
                                        'lugares por preencher',
                                    )}
                                </button>
                            ) : (
                                <span className="text-muted-foreground">
                                    Sem lugares vazios
                                </span>
                            )}
                            {conflictCount > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setView('events');
                                        setFilter('conflicts');
                                        window.scrollTo({
                                            top: 0,
                                            behavior: 'smooth',
                                        });
                                    }}
                                    className="inline-flex min-h-9 items-center font-medium text-amber-800 underline-offset-4 hover:underline dark:text-amber-300"
                                >
                                    {plural(
                                        conflictCount,
                                        'conflito',
                                        'conflitos',
                                    )}
                                </button>
                            )}
                        </p>
                        <ConfirmDialog
                            title="Publicar a escala?"
                            description={publishDescription}
                            confirmLabel="Publicar"
                            processing={busy === 'publish'}
                            onConfirm={() =>
                                run('publish', publish(schedule.id).url, false)
                            }
                        >
                            <Button
                                className="min-h-11"
                                disabled={busy !== null}
                            >
                                {busy === 'publish' && <Spinner />}
                                Publicar
                            </Button>
                        </ConfirmDialog>
                    </section>
                )
            )}

            <AssignDialog target={target} onClose={() => setTarget(null)} />
        </>
    );
}

/** Each volunteer's shifts in event order, for "Por pessoa". */
function shiftsByVolunteer(events: EventRow[]): Map<number, PersonShift[]> {
    const shifts = new Map<number, PersonShift[]>();

    for (const event of events) {
        for (const position of event.positions) {
            for (const assignment of position.assignments) {
                shifts.set(assignment.volunteerId, [
                    ...(shifts.get(assignment.volunteerId) ?? []),
                    {
                        eventId: event.id,
                        date: event.date,
                        label: `${event.startTime} ${position.role}`,
                        conflict: assignment.conflict,
                    },
                ]);
            }
        }
    }

    return shifts;
}

ScheduleEdit.layout = {
    breadcrumbs: [{ title: 'Escalas', href: index() }],
};
