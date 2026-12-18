import { TriangleAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatShortDate } from '@/lib/format';

export type PersonShift = {
    eventId: number;
    date: string;
    label: string;
    conflict: boolean;
};

type Person = { id: number; name: string; shifts: PersonShift[] };

/**
 * "Por pessoa": how the load is spread. Who serves most, who serves twice on the same day,
 * and who has no shift at all, so fairness can be checked before publishing.
 */
export function SchedulePeople({
    team,
    shiftsByVolunteer,
    namesByVolunteer,
    onOpenEvent,
}: {
    team: { id: number; name: string }[];
    shiftsByVolunteer: Map<number, PersonShift[]>;
    namesByVolunteer: Map<number, string>;
    onOpenEvent: (eventId: number) => void;
}) {
    const people = new Map<number, Person>();

    for (const member of team) {
        people.set(member.id, { ...member, shifts: [] });
    }

    for (const [id, shifts] of shiftsByVolunteer) {
        people.set(id, {
            id,
            name: people.get(id)?.name ?? namesByVolunteer.get(id) ?? '',
            shifts,
        });
    }

    const serving = [...people.values()]
        .filter((person) => person.shifts.length > 0)
        .sort(
            (a, b) =>
                b.shifts.length - a.shifts.length ||
                a.name.localeCompare(b.name, 'pt'),
        );
    const idle = [...people.values()]
        .filter((person) => person.shifts.length === 0)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    const most = serving[0]?.shifts.length ?? 0;

    return (
        <div className="space-y-6">
            <section aria-labelledby="people-serving" className="space-y-2">
                <h2 id="people-serving" className="font-medium">
                    Com turnos{' '}
                    <span className="text-muted-foreground tabular-nums">
                        ({serving.length})
                    </span>
                </h2>
                {serving.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                        Ainda ninguém foi escalado.
                    </p>
                ) : (
                    <ul className="divide-y rounded-lg border">
                        {serving.map((person) => {
                            const days = new Map<string, number>();

                            for (const shift of person.shifts) {
                                days.set(
                                    shift.date,
                                    (days.get(shift.date) ?? 0) + 1,
                                );
                            }

                            const sameDay = [...days.values()].filter(
                                (count) => count > 1,
                            ).length;
                            const conflicts = person.shifts.filter(
                                (shift) => shift.conflict,
                            ).length;

                            return (
                                <li
                                    key={person.id}
                                    className="grid gap-2 p-3 sm:grid-cols-[14rem_1fr]"
                                >
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-medium">
                                            {person.name}
                                        </span>
                                        <span className="text-sm text-muted-foreground tabular-nums">
                                            {person.shifts.length === 1
                                                ? '1 turno'
                                                : `${person.shifts.length} turnos`}
                                        </span>
                                        {most > 2 &&
                                            person.shifts.length === most && (
                                                <Badge variant="outline">
                                                    Mais turnos
                                                </Badge>
                                            )}
                                        {sameDay > 0 && (
                                            <Badge
                                                variant="outline"
                                                className="border-amber-400 text-amber-800 dark:text-amber-300"
                                            >
                                                {sameDay === 1
                                                    ? '2 turnos no mesmo dia'
                                                    : `${sameDay} dias com 2 turnos`}
                                            </Badge>
                                        )}
                                        {conflicts > 0 && (
                                            <Badge
                                                variant="outline"
                                                className="border-amber-400 text-amber-800 dark:text-amber-300"
                                            >
                                                <TriangleAlert aria-hidden="true" />
                                                {conflicts === 1
                                                    ? '1 conflito'
                                                    : `${conflicts} conflitos`}
                                            </Badge>
                                        )}
                                    </div>
                                    <ul className="flex flex-wrap gap-1.5">
                                        {person.shifts.map((shift, index) => (
                                            <li
                                                key={`${shift.eventId}-${index}`}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        onOpenEvent(
                                                            shift.eventId,
                                                        )
                                                    }
                                                    className="min-h-9 rounded-md border px-2 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                                >
                                                    <span className="inline-block first-letter:uppercase">
                                                        {formatShortDate(
                                                            `${shift.date}T12:00:00Z`,
                                                        )}
                                                    </span>{' '}
                                                    <span className="text-muted-foreground">
                                                        {shift.label}
                                                    </span>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>

            <section aria-labelledby="people-idle" className="space-y-2">
                <h2 id="people-idle" className="font-medium">
                    Sem turnos nesta escala{' '}
                    <span className="text-muted-foreground tabular-nums">
                        ({idle.length})
                    </span>
                </h2>
                {idle.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                        Todos os voluntários activos têm pelo menos um turno.
                    </p>
                ) : (
                    <p className="text-sm leading-relaxed">
                        {idle.map((person) => person.name).join(', ')}
                    </p>
                )}
            </section>
        </div>
    );
}
