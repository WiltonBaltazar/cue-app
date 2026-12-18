<?php

namespace App\Console\Commands;

use App\Actions\Scheduling\ScheduleChanges;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;

#[Signature('schedules:send-changes')]
#[Description('Send held changes to published schedules once they have waited long enough')]
class SendScheduleChanges extends Command
{
    public function handle(ScheduleChanges $changes): int
    {
        $notified = $changes->sendOverdue();

        $this->info("{$notified} voluntários avisados de alterações.");

        return self::SUCCESS;
    }
}
