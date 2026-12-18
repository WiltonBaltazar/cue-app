<?php

namespace App\Actions\Scheduling;

use App\Models\Schedule;
use App\Models\ScheduleChangeNotice;
use App\Models\User;
use App\Notifications\AssignmentChanged;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Notices of changes to a published schedule. They are held so a coordinator can make several
 * fixes and send them at once; anything left is sent automatically after HOLD_MINUTES.
 * A change undone before sending (added, then removed again) is never sent at all.
 */
class ScheduleChanges
{
    public const HOLD_MINUTES = 10;

    public function record(Schedule $schedule, ?User $user, bool $added, string $shift): void
    {
        if ($user === null || ! $schedule->isPublished()) {
            return;
        }

        // The opposite change for the same shift cancels out instead of sending both.
        $opposite = ScheduleChangeNotice::query()
            ->where('schedule_id', $schedule->id)
            ->where('user_id', $user->id)
            ->where('shift', $shift)
            ->where('added', ! $added)
            ->first();

        if ($opposite !== null) {
            $opposite->delete();

            return;
        }

        ScheduleChangeNotice::query()->create([
            'schedule_id' => $schedule->id,
            'user_id' => $user->id,
            'added' => $added,
            'shift' => $shift,
        ]);
    }

    public function pendingCount(Schedule $schedule): int
    {
        return ScheduleChangeNotice::query()->where('schedule_id', $schedule->id)->count();
    }

    /**
     * When the oldest held notice goes out on its own, or null when nothing is held.
     */
    public function sendsAt(Schedule $schedule): ?\DateTimeInterface
    {
        $oldest = ScheduleChangeNotice::query()->where('schedule_id', $schedule->id)->min('created_at');

        return $oldest === null ? null : now()->parse($oldest)->addMinutes(self::HOLD_MINUTES);
    }

    /**
     * @return int volunteers notified
     */
    public function send(Schedule $schedule): int
    {
        return $this->dispatch(ScheduleChangeNotice::query()->where('schedule_id', $schedule->id));
    }

    /**
     * Sends every notice held longer than HOLD_MINUTES (scheduled every minute).
     *
     * @return int volunteers notified
     */
    public function sendOverdue(): int
    {
        $schedules = ScheduleChangeNotice::query()
            ->where('created_at', '<=', now()->subMinutes(self::HOLD_MINUTES))
            ->distinct()
            ->pluck('schedule_id');

        return $schedules->sum(fn (int $id) => $this->dispatch(ScheduleChangeNotice::query()->where('schedule_id', $id)));
    }

    public function discard(Schedule $schedule): void
    {
        ScheduleChangeNotice::query()->where('schedule_id', $schedule->id)->delete();
    }

    /**
     * @param  Builder<ScheduleChangeNotice>  $query
     */
    private function dispatch($query): int
    {
        $notices = DB::transaction(function () use ($query) {
            $notices = (clone $query)->with('user')->orderBy('id')->lockForUpdate()->get();
            ScheduleChangeNotice::query()->whereKey($notices->modelKeys())->delete();

            return $notices;
        });

        foreach ($notices as $notice) {
            $notice->user?->notify(new AssignmentChanged($notice->added, $notice->shift));
        }

        return $notices->pluck('user_id')->unique()->count();
    }
}
