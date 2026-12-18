<?php

namespace App\Http\Controllers\Coordinator;

use App\Actions\Events\GenerateOccurrences;
use App\Actions\Scheduling\CopyLockedAssignments;
use App\Actions\Scheduling\DeleteSchedule;
use App\Actions\Scheduling\GenerateEvent;
use App\Actions\Scheduling\GenerateSchedule;
use App\Actions\Scheduling\PublishSchedule;
use App\Actions\Scheduling\ScheduleChanges;
use App\Actions\Scheduling\UnpublishSchedule;
use App\Domain\Scheduling\Violation;
use App\Enums\VolunteerStatus;
use App\Http\Controllers\Controller;
use App\Models\Assignment;
use App\Models\Event;
use App\Models\Position;
use App\Models\Schedule;
use App\Models\User;
use App\Models\Volunteer;
use App\Support\LocalTime;
use Illuminate\Container\Attributes\CurrentUser;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Schedules: create a period, generate, edit, publish, delete (US3).
 */
class ScheduleController extends Controller
{
    public function index(DeleteSchedule $delete): Response
    {
        Gate::authorize('viewAny', Schedule::class);

        $nextMonth = LocalTime::today()->addMonthNoOverflow()->startOfMonth();

        return Inertia::render('coord/schedules/index', [
            'schedules' => Schedule::query()->orderByDesc('starts_on')->with('event:id,name')->withCount('assignments')->get()
                ->map(fn (Schedule $schedule) => [
                    ...$this->fillOf($schedule),
                    'id' => $schedule->id,
                    'eventName' => $schedule->event?->name,
                    'startsOn' => $schedule->starts_on->toDateString(),
                    'endsOn' => $schedule->ends_on->toDateString(),
                    'status' => $schedule->status->value,
                    'statusLabel' => $schedule->status->label(),
                    'assignments' => $schedule->assignments_count,
                    'deleteImpact' => $delete->impact($schedule),
                ])->values(),
            // Pinned assignments in the latest period schedule, offered to a new one.
            'lockedToCopy' => Assignment::query()
                ->active()
                ->where('is_locked', true)
                ->whereHas('schedule', fn ($query) => $query->forRange()->whereKey(Schedule::query()->forRange()->orderByDesc('ends_on')->limit(1)->select('id')))
                ->count(),
            'suggestedStart' => $nextMonth->toDateString(),
            'suggestedEnd' => $nextMonth->endOfMonth()->toDateString(),
        ]);
    }

    /**
     * Places filled vs required in a schedule's events, for the list.
     *
     * @return array{filled: int, required: int}
     */
    private function fillOf(Schedule $schedule): array
    {
        $positions = $schedule->events()
            ->scheduled()
            ->with(['positions' => fn ($query) => $query->withCount(['assignments' => fn ($query) => $query->active()])])
            ->get()
            ->flatMap(fn (Event $event) => $event->positions);

        return [
            'required' => (int) $positions->sum('quantity'),
            'filled' => (int) $positions->sum(fn (Position $position) => min($position->quantity, (int) $position->getAttribute('assignments_count'))),
        ];
    }

    public function store(Request $request, #[CurrentUser] User $coordinator, GenerateSchedule $generate, GenerateOccurrences $occurrences, CopyLockedAssignments $copy): RedirectResponse
    {
        Gate::authorize('create', Schedule::class);

        $validated = $request->validate([
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after_or_equal:starts_on', 'before_or_equal:'.$request->date('starts_on')?->addDays(62)->toDateString()],
            'generate' => ['sometimes', 'boolean'],
            'copy_locked' => ['sometimes', 'boolean'],
        ], [
            'ends_on.before_or_equal' => 'Uma escala cobre no máximo dois meses.',
        ], [
            'starts_on' => 'início',
            'ends_on' => 'fim',
        ]);

        $overlaps = Schedule::query()
            ->forRange()
            ->where('starts_on', '<=', $validated['ends_on'])
            ->where('ends_on', '>=', $validated['starts_on'])
            ->exists();

        if ($overlaps) {
            return back()->withErrors(['starts_on' => 'Já existe uma escala que cobre parte destas datas.'])->withInput();
        }

        $schedule = Schedule::query()->create([
            'starts_on' => $validated['starts_on'],
            'ends_on' => $validated['ends_on'],
            'created_by' => $coordinator->id,
        ]);

        // Pinned people from the previous period go in first, so generation fills around them.
        $copied = 0;

        if ($request->boolean('copy_locked')) {
            $occurrences->fillBetween($schedule->starts_on, $schedule->ends_on);
            $copied = $copy->handle($schedule, $coordinator);
        }

        if ($request->boolean('generate', true)) {
            $this->flashGeneration($schedule, $generate->handle($schedule), $copied);
        } else {
            // An empty schedule is filled by hand; "Gerar de novo" can still propose later.
            $occurrences->fillBetween($schedule->starts_on, $schedule->ends_on);

            Inertia::flash('toast', ['type' => 'success', 'message' => $copied > 0
                ? "Escala criada com {$copied} fixações da escala anterior. Escolha as restantes pessoas."
                : 'Escala criada vazia. Escolha as pessoas em cada posição.']);
        }

        return to_route('coord.schedules.edit', $schedule);
    }

    public function edit(Schedule $schedule, ScheduleChanges $changes, UnpublishSchedule $unpublish): Response
    {
        Gate::authorize('update', $schedule);

        $events = $schedule->events()
            ->with([
                'positions.teamRole',
                'positions.assignments' => fn ($query) => $query->active()->with(['volunteer', 'updater']),
            ])
            ->orderBy('date')
            ->orderBy('starts_at')
            ->get();

        $report = collect($schedule->generation_report ?? []);
        $schedule->loadMissing('publisher');
        $names = Volunteer::query()
            ->whereIn('id', $report->pluck('suggestions')->flatten(1)->pluck('volunteerId')->unique())
            ->pluck('full_name', 'id');

        return Inertia::render('coord/schedules/edit', [
            'schedule' => [
                'id' => $schedule->id,
                'eventName' => $schedule->event?->name,
                'startsOn' => $schedule->starts_on->toDateString(),
                'endsOn' => $schedule->ends_on->toDateString(),
                'status' => $schedule->status->value,
                'statusLabel' => $schedule->status->label(),
                'publishedAt' => $schedule->published_at?->toIso8601String(),
                'publishedBy' => $schedule->publisher?->name,
                'generatedAt' => $schedule->generated_at?->toIso8601String(),
                'pendingChanges' => $changes->pendingCount($schedule),
                'changesSendAt' => $changes->sendsAt($schedule)?->format(DATE_ATOM),
                'unpublishBlockedReason' => $schedule->isPublished() ? $unpublish->blockedReason($schedule) : null,
                'unpublishUntil' => $schedule->published_at?->addMinutes(UnpublishSchedule::WINDOW_MINUTES)->toIso8601String(),
            ],
            'events' => $events->map(fn (Event $event) => [
                'id' => $event->id,
                'name' => $event->name,
                'date' => $event->date->toDateString(),
                'startTime' => LocalTime::timeOf($event->starts_at),
                'arrivalTime' => LocalTime::timeOf($event->arrival_at),
                'cancelled' => $event->isCancelled(),
                'upcoming' => $event->starts_at->isFuture(),
                'positions' => $event->positions->map(fn (Position $position) => [
                    'id' => $position->id,
                    'role' => $position->teamRole->name,
                    'quantity' => $position->quantity,
                    'minLevel' => $position->min_level?->label(),
                    'assignments' => $position->assignments->map(fn (Assignment $assignment) => [
                        'id' => $assignment->id,
                        'volunteerId' => $assignment->volunteer_id,
                        'name' => $assignment->volunteer->full_name,
                        'lockVersion' => $assignment->lock_version,
                        'source' => $assignment->source,
                        'locked' => $assignment->is_locked,
                        'overrideNote' => $assignment->override_note,
                        'conflict' => $assignment->conflict_flagged_at !== null,
                    ])->values(),
                ])->values(),
            ])->values(),
            'gaps' => $report->map(fn (array $gap) => [
                ...$gap,
                'suggestions' => collect($gap['suggestions'])->map(fn (array $suggestion) => [
                    'volunteerId' => $suggestion['volunteerId'],
                    'name' => $names[$suggestion['volunteerId']] ?? '',
                    'reasons' => array_map(fn (string $value) => Violation::from($value)->message(), $suggestion['violations']),
                ])->values(),
            ])->values(),
            'volunteersToNotify' => $schedule->assignments()->active()->distinct()->count('volunteer_id'),
            // Everyone who could serve, so "Por pessoa" also shows who has no shift at all.
            'team' => Volunteer::query()
                ->where('status', VolunteerStatus::Active)
                ->orderBy('full_name')
                ->get(['id', 'full_name'])
                ->map(fn (Volunteer $volunteer) => ['id' => $volunteer->id, 'name' => $volunteer->full_name])
                ->values(),
        ]);
    }

    public function generate(Schedule $schedule, GenerateSchedule $generate): RedirectResponse
    {
        Gate::authorize('update', $schedule);

        $this->flashGeneration($schedule, $generate->handle($schedule));

        return to_route('coord.schedules.edit', $schedule);
    }

    /**
     * Fills one event without regenerating the whole schedule, e.g. an extraordinary event.
     */
    public function generateEvent(Schedule $schedule, Event $event, GenerateEvent $generate): RedirectResponse
    {
        Gate::authorize('update', $schedule);
        abort_unless($event->date->betweenIncluded($schedule->starts_on, $schedule->ends_on), 404);

        $result = $generate->handle($schedule, $event);

        Inertia::flash('toast', ['type' => 'success', 'message' => $result['missing'] === 0
            ? "{$event->name}: {$result['created']} atribuições, sem lacunas."
            : "{$event->name}: {$result['created']} atribuições, {$result['missing']} lugares por preencher."]);

        return to_route('coord.schedules.edit', $schedule);
    }

    public function publish(Schedule $schedule, #[CurrentUser] User $coordinator, PublishSchedule $publish): RedirectResponse
    {
        Gate::authorize('update', $schedule);

        $notified = $publish->handle($schedule, $coordinator);

        Inertia::flash('toast', ['type' => 'success', 'message' => "Escala publicada. {$notified} voluntários notificados."]);

        return to_route('coord.schedules.edit', $schedule);
    }

    /**
     * Sends the held changes to a published schedule now instead of waiting.
     */
    public function sendChanges(Schedule $schedule, ScheduleChanges $changes): RedirectResponse
    {
        Gate::authorize('update', $schedule);

        $notified = $changes->send($schedule);

        Inertia::flash('toast', ['type' => 'success', 'message' => $notified === 1
            ? 'Alterações enviadas a 1 voluntário.'
            : "Alterações enviadas a {$notified} voluntários."]);

        return to_route('coord.schedules.edit', $schedule);
    }

    public function unpublish(Schedule $schedule, UnpublishSchedule $unpublish): RedirectResponse
    {
        Gate::authorize('update', $schedule);

        $notified = $unpublish->handle($schedule);

        Inertia::flash('toast', ['type' => 'success', 'message' => "A escala voltou a rascunho. {$notified} voluntários foram avisados de que está em revisão."]);

        return to_route('coord.schedules.edit', $schedule);
    }

    public function destroy(Schedule $schedule, DeleteSchedule $delete): RedirectResponse
    {
        Gate::authorize('delete', $schedule);

        $notified = $delete->handle($schedule);

        Inertia::flash('toast', ['type' => 'success', 'message' => $this->deletedMessage(1, $notified)]);

        return to_route('coord.schedules.index');
    }

    public function destroyMany(Request $request, DeleteSchedule $delete): RedirectResponse
    {
        Gate::authorize('delete', Schedule::class);

        $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:schedules,id'],
        ], [
            'ids.required' => 'Seleccione pelo menos uma escala.',
        ]);

        $schedules = Schedule::query()->whereKey($request->array('ids'))->get();
        $notified = $schedules->sum(fn (Schedule $schedule) => $delete->handle($schedule));

        Inertia::flash('toast', ['type' => 'success', 'message' => $this->deletedMessage($schedules->count(), $notified)]);

        return to_route('coord.schedules.index');
    }

    private function deletedMessage(int $deleted, int $notified): string
    {
        $text = $deleted === 1 ? 'Escala apagada.' : "{$deleted} escalas apagadas.";

        return $notified > 0 ? "{$text} {$notified} voluntários foram avisados." : $text;
    }

    /**
     * @param  array{created: int, missing: int}  $result
     */
    private function flashGeneration(Schedule $schedule, array $result, int $copied = 0): void
    {
        if ($schedule->events()->scheduled()->doesntExist()) {
            Inertia::flash('toast', ['type' => 'warning', 'message' => 'Não há eventos neste período. Verifique se as actividades estão activas.']);

            return;
        }

        $message = $result['missing'] === 0
            ? "Proposta gerada: {$result['created']} atribuições, sem lacunas."
            : "Proposta gerada: {$result['created']} atribuições, {$result['missing']} lugares por preencher.";

        if ($copied > 0) {
            $message .= " {$copied} fixações vieram da escala anterior.";
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => $message]);
    }
}
