<?php

namespace App\Models;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A change to a published schedule that a volunteer has not been told about yet. Sent with
 * "Enviar alterações", or automatically after a few minutes (SendScheduleChanges).
 *
 * @property int $id
 * @property int $schedule_id
 * @property int $user_id
 * @property bool $added
 * @property string $shift
 * @property CarbonImmutable $created_at
 */
class ScheduleChangeNotice extends Model
{
    protected $fillable = ['schedule_id', 'user_id', 'added', 'shift'];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'added' => 'boolean',
            'created_at' => 'immutable_datetime',
        ];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * @return BelongsTo<Schedule, $this>
     */
    public function schedule(): BelongsTo
    {
        return $this->belongsTo(Schedule::class);
    }
}
