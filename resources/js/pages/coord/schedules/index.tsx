import { Head, Link, router, useForm } from '@inertiajs/react';
import { ChevronRight, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { ConfirmDialog } from '@/components/app/confirm-dialog';
import Heading from '@/components/heading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { CheckboxField, TextField } from '@/components/volunteer-form/fields';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
    destroy,
    destroyMany,
    edit,
    index,
    store,
} from '@/routes/coord/schedules';

type ScheduleRow = {
    id: number;
    eventName: string | null;
    startsOn: string;
    endsOn: string;
    status: 'draft' | 'published';
    statusLabel: string;
    assignments: number;
    filled: number;
    required: number;
    /** Only non-zero for published schedules: who is told, and history that goes. */
    deleteImpact: { shifts: number; people: number; past: number };
};

function period(schedule: ScheduleRow): string {
    if (schedule.eventName !== null) {
        return `${schedule.eventName} · ${formatDate(`${schedule.startsOn}T12:00:00Z`)}`;
    }

    return `${formatDate(`${schedule.startsOn}T12:00:00Z`)} – ${formatDate(`${schedule.endsOn}T12:00:00Z`)}`;
}

/**
 * What deleting means, said plainly before it happens (FR-039).
 */
function deleteDescription(rows: ScheduleRow[]): string {
    const people = rows.reduce((sum, row) => sum + row.deleteImpact.people, 0);
    const past = rows.reduce((sum, row) => sum + row.deleteImpact.past, 0);
    const assignments = rows.reduce((sum, row) => sum + row.assignments, 0);

    const parts = [
        assignments === 1
            ? 'A atribuição é apagada.'
            : `As ${assignments} atribuições são apagadas.`,
        people > 0
            ? `${people} voluntários com turnos futuros serão avisados.`
            : 'Ninguém é notificado.',
    ];

    if (past > 0) {
        parts.push(
            `Inclui ${past} turnos já realizados: saem também do histórico de participação.`,
        );
    }

    return `${parts.join(' ')} Não é possível desfazer.`;
}

/** Overlapping period schedules, caught before the server refuses them. */
function overlapping(
    schedules: ScheduleRow[],
    start: string,
    end: string,
): ScheduleRow | undefined {
    if (!start || !end) {
        return undefined;
    }

    return schedules.find(
        (schedule) =>
            schedule.eventName === null &&
            schedule.startsOn <= end &&
            schedule.endsOn >= start,
    );
}

/** What the coordinator should do next with this schedule. */
function nextStep(schedule: ScheduleRow): string {
    const missing = schedule.required - schedule.filled;

    if (schedule.status === 'published') {
        return missing > 0
            ? `${missing === 1 ? '1 lugar' : `${missing} lugares`} por preencher`
            : 'Completa';
    }

    if (schedule.required === 0) {
        return 'Sem eventos';
    }

    return missing > 0
        ? `Preencher ${missing === 1 ? '1 lugar' : `${missing} lugares`}`
        : 'Pronta a publicar';
}

type Props = {
    schedules: ScheduleRow[];
    lockedToCopy: number;
    suggestedStart: string;
    suggestedEnd: string;
};

export default function SchedulesIndex({
    schedules,
    lockedToCopy,
    suggestedStart,
    suggestedEnd,
}: Props) {
    // "?de=…&ate=…" from the coverage page opens the form on those dates.
    const params =
        typeof window === 'undefined'
            ? new URLSearchParams()
            : new URLSearchParams(window.location.search);
    const form = useForm({
        starts_on: params.get('de') ?? suggestedStart,
        ends_on: params.get('ate') ?? params.get('de') ?? suggestedEnd,
        generate: true,
        copy_locked: lockedToCopy > 0,
    });
    const [creating, setCreating] = useState(
        schedules.length === 0 || params.has('de'),
    );
    const clash = overlapping(
        schedules,
        form.data.starts_on,
        form.data.ends_on,
    );
    const [selected, setSelected] = useState<number[]>([]);
    const [deleting, setDeleting] = useState(false);
    const selectedRows = schedules.filter((schedule) =>
        selected.includes(schedule.id),
    );

    const toggle = (id: number, on: boolean) =>
        setSelected((current) =>
            on
                ? [...current, id]
                : current.filter((selectedId) => selectedId !== id),
        );

    const deleteOptions = {
        preserveScroll: true,
        onStart: () => setDeleting(true),
        onFinish: () => setDeleting(false),
        onSuccess: () => setSelected([]),
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post(store().url);
    };

    return (
        <>
            <Head title="Escalas" />

            <div className="space-y-6 p-4 lg:max-w-3xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-2xl font-semibold">Escalas</h1>
                    {!creating && (
                        <Button
                            className="min-h-11"
                            onClick={() => setCreating(true)}
                        >
                            <Plus aria-hidden="true" />
                            Nova escala
                        </Button>
                    )}
                </div>

                {creating && (
                    <form
                        onSubmit={submit}
                        className="space-y-4 rounded-lg border p-4"
                    >
                        <Heading
                            variant="small"
                            title="Nova escala"
                            description="Escolha as datas. O sistema propõe as atribuições respeitando funções, disponibilidade e ausências; depois ajusta e publica."
                        />
                        <div className="grid gap-4 sm:grid-cols-2">
                            <TextField
                                label="De"
                                type="date"
                                value={form.data.starts_on}
                                onChange={(e) =>
                                    form.setData('starts_on', e.target.value)
                                }
                                error={form.errors.starts_on}
                            />
                            <TextField
                                label="Até"
                                type="date"
                                value={form.data.ends_on}
                                onChange={(e) =>
                                    form.setData('ends_on', e.target.value)
                                }
                                error={form.errors.ends_on}
                            />
                        </div>
                        {clash && !form.errors.starts_on && (
                            <p
                                role="alert"
                                className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-300"
                            >
                                <TriangleAlert
                                    className="mt-0.5 size-4 shrink-0"
                                    aria-hidden="true"
                                />
                                <span>
                                    Estas datas sobrepõem-se à escala{' '}
                                    <Link
                                        href={edit(clash.id)}
                                        className="font-medium underline underline-offset-4"
                                    >
                                        {period(clash)}
                                    </Link>
                                    . Escolha datas a seguir a ela.
                                </span>
                            </p>
                        )}
                        <CheckboxField
                            label="Gerar proposta automaticamente"
                            hint="Desmarque para criar a escala vazia e escolher cada pessoa à mão."
                            checked={form.data.generate}
                            onChange={(checked) =>
                                form.setData('generate', checked)
                            }
                        />
                        {lockedToCopy > 0 && (
                            <CheckboxField
                                label={
                                    lockedToCopy === 1
                                        ? 'Manter a fixação da escala anterior'
                                        : `Manter as ${lockedToCopy} fixações da escala anterior`
                                }
                                hint="Quem estava fixo numa actividade recorrente fica no mesmo lugar, no mesmo dia da semana e à mesma hora."
                                checked={form.data.copy_locked}
                                onChange={(checked) =>
                                    form.setData('copy_locked', checked)
                                }
                            />
                        )}
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="submit"
                                className="min-h-11"
                                disabled={
                                    form.processing || clash !== undefined
                                }
                            >
                                {form.processing && <Spinner />}
                                {form.data.generate
                                    ? 'Gerar proposta'
                                    : 'Criar escala vazia'}
                            </Button>
                            {schedules.length > 0 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    className="min-h-11"
                                    onClick={() => setCreating(false)}
                                >
                                    Cancelar
                                </Button>
                            )}
                        </div>
                    </form>
                )}

                {schedules.length > 1 && (
                    <div className="flex min-h-11 flex-wrap items-center gap-3">
                        <label
                            htmlFor="select-all-schedules"
                            className="flex items-center gap-2 text-sm"
                        >
                            <Checkbox
                                id="select-all-schedules"
                                className="size-5"
                                checked={
                                    selected.length === schedules.length
                                        ? true
                                        : selected.length > 0
                                          ? 'indeterminate'
                                          : false
                                }
                                onCheckedChange={(checked) =>
                                    setSelected(
                                        checked === true
                                            ? schedules.map(
                                                  (schedule) => schedule.id,
                                              )
                                            : [],
                                    )
                                }
                            />
                            Seleccionar todas
                        </label>
                        {selected.length > 0 && (
                            <ConfirmDialog
                                title={
                                    selected.length === 1
                                        ? 'Apagar 1 escala?'
                                        : `Apagar ${selected.length} escalas?`
                                }
                                description={deleteDescription(selectedRows)}
                                confirmLabel="Apagar"
                                destructive
                                processing={deleting}
                                onConfirm={() =>
                                    router.delete(destroyMany().url, {
                                        data: { ids: selected },
                                        ...deleteOptions,
                                    })
                                }
                            >
                                <Button
                                    variant="destructive"
                                    className="ml-auto min-h-11"
                                    disabled={deleting}
                                >
                                    <Trash2 aria-hidden="true" />
                                    Apagar {selected.length}{' '}
                                    {selected.length === 1
                                        ? 'seleccionada'
                                        : 'seleccionadas'}
                                </Button>
                            </ConfirmDialog>
                        )}
                    </div>
                )}

                <ul className="divide-y rounded-lg border">
                    {schedules.length === 0 && (
                        <li className="p-4 text-center text-sm text-muted-foreground">
                            Ainda não há escalas.
                        </li>
                    )}
                    {schedules.map((schedule) => (
                        <li
                            key={schedule.id}
                            className={cn(
                                'flex items-center gap-2',
                                schedules.length > 1 && 'pl-4',
                            )}
                        >
                            {schedules.length > 1 && (
                                <Checkbox
                                    className="size-5"
                                    checked={selected.includes(schedule.id)}
                                    onCheckedChange={(checked) =>
                                        toggle(schedule.id, checked === true)
                                    }
                                    aria-label={`Seleccionar escala ${period(schedule)}`}
                                />
                            )}
                            <Link
                                href={edit(schedule.id)}
                                className="flex min-h-11 flex-1 items-center gap-3 p-4 hover:bg-muted/50"
                            >
                                <span className="min-w-0 flex-1">
                                    <span className="flex flex-wrap items-center gap-2">
                                        <span className="font-medium">
                                            {period(schedule)}
                                        </span>
                                        <Badge
                                            variant={
                                                schedule.status === 'published'
                                                    ? 'default'
                                                    : 'secondary'
                                            }
                                        >
                                            {schedule.statusLabel}
                                        </Badge>
                                    </span>
                                    <span className="mt-1 flex flex-wrap gap-x-3 text-sm">
                                        <span className="text-muted-foreground tabular-nums">
                                            {schedule.filled}/
                                            {schedule.required} lugares
                                        </span>
                                        <span
                                            className={
                                                schedule.filled <
                                                schedule.required
                                                    ? 'font-medium text-red-700 dark:text-red-400'
                                                    : 'text-muted-foreground'
                                            }
                                        >
                                            {nextStep(schedule)}
                                        </span>
                                    </span>
                                </span>
                                <ChevronRight
                                    className="size-4 shrink-0 text-muted-foreground"
                                    aria-hidden="true"
                                />
                            </Link>
                            <ConfirmDialog
                                title={`Apagar a escala ${period(schedule)}?`}
                                description={deleteDescription([schedule])}
                                confirmLabel="Apagar"
                                destructive
                                processing={deleting}
                                onConfirm={() =>
                                    router.delete(
                                        destroy(schedule.id).url,
                                        deleteOptions,
                                    )
                                }
                            >
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="mr-2 size-11"
                                    aria-label={`Apagar escala ${period(schedule)}`}
                                    disabled={deleting}
                                >
                                    <Trash2 aria-hidden="true" />
                                </Button>
                            </ConfirmDialog>
                        </li>
                    ))}
                </ul>
            </div>
        </>
    );
}

SchedulesIndex.layout = {
    breadcrumbs: [{ title: 'Escalas', href: index() }],
};
