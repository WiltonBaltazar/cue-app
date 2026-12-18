<?php

namespace App\Actions\Scheduling;

use App\Models\Assignment;
use App\Models\Event;
use App\Models\Schedule;
use App\Models\User;
use App\Support\LocalTime;
use Illuminate\Support\Collection;
use Illuminate\Validation\ValidationException;

/**
 * Carries the pinned ("fixadas") assignments of the previous period schedule into a new draft:
 * whoever was pinned to a recurring activity's role keeps that role at the same activity on the
 * same weekday and time. Places that are full, or people already at that event, are skipped;
 * generation then fills around them.
 */
class CopyLockedAssignments
{
    public function __construct(private AssignVolunteer $assign) {}

    /**
     * The period schedule that ends last before this one starts.
     */
    public function previousFor(Schedule $schedule): ?Schedule
    {
        return Schedule::query()
            ->forRange()
            ->whereKeyNot($schedule->id)
            ->where('ends_on', '<', $schedule->starts_on->toDateString())
            ->orderByDesc('ends_on')
            ->first();
    }

    /**
     * @return int assignments copied
     */
    public function handle(Schedule $schedule, User $coordinator): int
    {
        $previous = $this->previousFor($schedule);

        if ($previous === null || $schedule->isPublished()) {
            return 0;
        }

        $locked = $previous->assignments()
            ->active()
            ->where('is_locked', true)
            ->with(['event', 'position', 'volunteer'])
            ->get()
            ->filter(fn (Assignment $assignment) => $assignment->event->activity_template_id !== null);

        if ($locked->isEmpty()) {
            return 0;
        }

        /** @var Collection<string, Collection<int, Event>> $targets */
        $targets = $schedule->events()
            ->whereNotNull('activity_template_id')
            ->with('positions')
            ->get()
            ->filter(fn (Event $event) => ! $event->isCancelled())
            ->groupBy(fn (Event $event) => $this->key($event));

        $copied = 0;

        foreach ($locked as $assignment) {
            foreach ($targets->get($this->key($assignment->event), collect()) as $event) {
                $position = $event->positions->firstWhere('team_role_id', $assignment->position->team_role_id);

                if ($position === null || $assignment->volunteer->status->hasLeft()) {
                    continue;
                }

                try {
                    $this->assign->handle($position->setRelation('event', $event), $assignment->volunteer, $coordinator);
                    $copied++;
                } catch (ValidationException) {
                    // Full place or already serving at that event: leave it to the generator.
                }
            }
        }

        return $copied;
    }

    private function key(Event $event): string
    {
        return $event->activity_template_id.'|'.$event->date->dayOfWeekIso.'|'.LocalTime::timeOf($event->starts_at);
    }
}
