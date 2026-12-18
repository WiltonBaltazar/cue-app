<?php

namespace App\Actions\Scheduling;

use App\Models\Assignment;
use App\Support\ShiftDescription;

/**
 * Takes a volunteer off a position. In a published schedule they are told, with the
 * other held changes (ScheduleChanges).
 */
class RemoveAssignment
{
    public function __construct(private ConcurrencyGuard $guard, private ScheduleChanges $changes) {}

    public function handle(Assignment $assignment, ?int $lockVersion): void
    {
        $this->guard->ensureCurrent($assignment, $lockVersion);

        $schedule = $assignment->schedule;
        $shift = ShiftDescription::of($assignment);
        $user = $assignment->volunteer->user;

        $assignment->delete();

        $this->changes->record($schedule, $user, false, $shift);
    }
}
