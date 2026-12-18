<?php

namespace App\Actions\Scheduling;

use App\Enums\AssignmentStatus;
use App\Enums\ScheduleStatus;
use App\Models\Assignment;
use App\Models\Schedule;
use App\Models\SwapRequest;
use App\Notifications\ScheduleUnpublished;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Takes a schedule published by mistake back to draft, within WINDOW_MINUTES and only while no
 * volunteer has acted on it yet (declined, or asked to swap). Everyone who was told is told it
 * is back under review; held change notices are dropped.
 */
class UnpublishSchedule
{
    public const WINDOW_MINUTES = 30;

    public function __construct(private ScheduleChanges $changes) {}

    /**
     * Why it can no longer go back to draft, or null when it can.
     */
    public function blockedReason(Schedule $schedule): ?string
    {
        if (! $schedule->isPublished() || $schedule->published_at === null) {
            return 'Esta escala não está publicada.';
        }

        if ($schedule->published_at->addMinutes(self::WINDOW_MINUTES)->isPast()) {
            return 'Só é possível voltar a rascunho nos primeiros '.self::WINDOW_MINUTES.' minutos depois de publicar.';
        }

        $acted = $schedule->assignments()->where('status', '!=', AssignmentStatus::Confirmed)->exists()
            || SwapRequest::query()->whereIn('assignment_id', $schedule->assignments()->select('id'))->exists();

        return $acted ? 'Já há voluntários que responderam a esta escala.' : null;
    }

    /**
     * @return int volunteers notified
     */
    public function handle(Schedule $schedule): int
    {
        $reason = $this->blockedReason($schedule);

        if ($reason !== null) {
            throw ValidationException::withMessages(['schedule' => $reason]);
        }

        $users = $schedule->assignments()->with('volunteer.user')->get()
            ->map(fn (Assignment $assignment) => $assignment->volunteer->user)
            ->filter()
            ->unique('id');

        DB::transaction(function () use ($schedule): void {
            $this->changes->discard($schedule);

            $schedule->status = ScheduleStatus::Draft;
            $schedule->published_by = null;
            $schedule->published_at = null;
            $schedule->save();
        });

        $period = $schedule->starts_on->format('d/m').'–'.$schedule->ends_on->format('d/m');

        foreach ($users as $user) {
            $user->notify(new ScheduleUnpublished($period));
        }

        return $users->count();
    }
}
