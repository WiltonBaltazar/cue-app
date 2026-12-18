<?php

use App\Actions\Scheduling\ScheduleChanges;
use App\Actions\Scheduling\UnpublishSchedule;
use App\Enums\AssignmentStatus;
use App\Enums\ScheduleStatus;
use App\Models\ActivityTemplate;
use App\Models\Assignment;
use App\Models\Schedule;
use App\Models\ScheduleChangeNotice;
use App\Models\User;
use App\Notifications\AssignmentChanged;
use App\Notifications\ScheduleUnpublished;
use App\Support\LocalTime;
use Illuminate\Support\Facades\Notification;
use Inertia\Testing\AssertableInertia;
use Tests\Support\ScheduleScenario;

beforeEach(function () {
    Notification::fake();
    $this->coordinator = User::factory()->coordinator()->create(['name' => 'Coordenadora Ana']);
    $this->scenario = ScheduleScenario::create();
});

function assignTo(object $test, int $volunteerId): void
{
    $test->actingAs($test->coordinator)->post(route('coord.assignments.store'), [
        'position_id' => $test->scenario->position->id,
        'volunteer_id' => $volunteerId,
    ])->assertSessionHasNoErrors();
}

function publishScenario(object $test): void
{
    $test->actingAs($test->coordinator)->post(route('coord.schedules.publish', $test->scenario->schedule))->assertSessionHasNoErrors();
    Notification::fake();
}

test('changes after publishing are held, then sent on their own after the hold time', function () {
    publishScenario($this);
    $volunteer = $this->scenario->volunteer();

    assignTo($this, $volunteer->id);

    Notification::assertNothingSent();
    expect(ScheduleChangeNotice::query()->count())->toBe(1);

    $this->artisan('schedules:send-changes')->assertSuccessful();
    Notification::assertNothingSent();

    $this->travel(ScheduleChanges::HOLD_MINUTES + 1)->minutes();
    $this->artisan('schedules:send-changes')->assertSuccessful();

    Notification::assertSentToTimes($volunteer->user, AssignmentChanged::class, 1);
    expect(ScheduleChangeNotice::query()->count())->toBe(0);
});

test('a change undone before sending is never sent', function () {
    publishScenario($this);
    $volunteer = $this->scenario->volunteer();
    assignTo($this, $volunteer->id);
    $assignment = Assignment::query()->firstOrFail();

    $this->actingAs($this->coordinator)
        ->delete(route('coord.assignments.destroy', $assignment), ['lock_version' => $assignment->lock_version])
        ->assertSessionHasNoErrors();

    expect(ScheduleChangeNotice::query()->count())->toBe(0);
    $this->actingAs($this->coordinator)->post(route('coord.schedules.send-changes', $this->scenario->schedule));
    Notification::assertNothingSent();
});

test('the editor shows held changes, who published and the whole team', function () {
    $volunteer = $this->scenario->volunteer();
    $idle = $this->scenario->volunteer();
    publishScenario($this);
    assignTo($this, $volunteer->id);

    $this->actingAs($this->coordinator)
        ->get(route('coord.schedules.edit', $this->scenario->schedule))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->where('schedule.pendingChanges', 1)
            ->where('schedule.publishedBy', 'Coordenadora Ana')
            ->where('schedule.unpublishBlockedReason', null)
            ->has('schedule.changesSendAt')
            ->where('team', fn ($team) => collect($team)->pluck('id')->contains($idle->id)));
});

test('a schedule published by mistake goes back to draft and everyone is told', function () {
    $volunteer = $this->scenario->volunteer();
    assignTo($this, $volunteer->id);
    publishScenario($this);
    assignTo($this, $this->scenario->volunteer()->id);

    $this->actingAs($this->coordinator)
        ->post(route('coord.schedules.unpublish', $this->scenario->schedule))
        ->assertSessionHasNoErrors();

    $schedule = $this->scenario->schedule->fresh();
    expect($schedule->status)->toBe(ScheduleStatus::Draft)
        ->and($schedule->published_at)->toBeNull()
        ->and(ScheduleChangeNotice::query()->count())->toBe(0);
    Notification::assertSentToTimes($volunteer->user, ScheduleUnpublished::class, 1);
    Notification::assertNotSentTo($volunteer->user, AssignmentChanged::class);
});

test('going back to draft is refused after the window', function () {
    assignTo($this, $this->scenario->volunteer()->id);
    publishScenario($this);
    $this->travel(UnpublishSchedule::WINDOW_MINUTES + 1)->minutes();

    $this->actingAs($this->coordinator)
        ->post(route('coord.schedules.unpublish', $this->scenario->schedule))
        ->assertSessionHasErrors('schedule');

    expect($this->scenario->schedule->fresh()->status)->toBe(ScheduleStatus::Published);
});

test('going back to draft is refused once a volunteer has answered', function () {
    assignTo($this, $this->scenario->volunteer()->id);
    publishScenario($this);
    Assignment::query()->update(['status' => AssignmentStatus::Declined]);

    $this->actingAs($this->coordinator)
        ->post(route('coord.schedules.unpublish', $this->scenario->schedule))
        ->assertSessionHasErrors('schedule');
});

test('removing someone from a draft offers to undo it', function () {
    $volunteer = $this->scenario->volunteer();
    assignTo($this, $volunteer->id);
    $assignment = Assignment::query()->firstOrFail();

    $this->actingAs($this->coordinator)
        ->delete(route('coord.assignments.destroy', $assignment), ['lock_version' => $assignment->lock_version])
        ->assertInertiaFlash('toast.action.label', 'Desfazer')
        ->assertInertiaFlash('toast.action.data.volunteer_id', $volunteer->id);

    $this->actingAs($this->coordinator)->post(route('coord.assignments.store'), [
        'position_id' => $this->scenario->position->id,
        'volunteer_id' => $volunteer->id,
    ])->assertSessionHasNoErrors();

    expect(Assignment::query()->where('volunteer_id', $volunteer->id)->count())->toBe(1);
});

test('a new schedule can keep the pinned people of the previous one', function () {
    $template = ActivityTemplate::factory()->withPosition($this->scenario->camera, 2)->create([
        'starts_on' => LocalTime::today()->subWeek()->toDateString(),
    ]);
    $this->scenario->event->update(['activity_template_id' => $template->id]);
    $volunteer = $this->scenario->volunteer();
    assignTo($this, $volunteer->id);

    $next = $this->scenario->schedule->ends_on->addDay();

    $this->actingAs($this->coordinator)
        ->get(route('coord.schedules.index'))
        ->assertInertia(fn (AssertableInertia $page) => $page->where('lockedToCopy', 1));

    $this->actingAs($this->coordinator)->post(route('coord.schedules.store'), [
        'starts_on' => $next->toDateString(),
        'ends_on' => $next->endOfMonth()->toDateString(),
        'generate' => false,
        'copy_locked' => true,
    ])->assertSessionHasNoErrors();

    $schedule = Schedule::query()->latest('id')->firstOrFail();
    $copied = $schedule->assignments()->get();

    expect($copied)->not->toBeEmpty()
        ->and($copied->every(fn (Assignment $assignment) => $assignment->volunteer_id === $volunteer->id && $assignment->is_locked))->toBeTrue()
        ->and($copied->count())->toBe($schedule->events()->count());
});

test('the schedule list shows how full each schedule is', function () {
    assignTo($this, $this->scenario->volunteer()->id);

    $this->actingAs($this->coordinator)
        ->get(route('coord.schedules.index'))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->where('schedules.0.filled', 1)
            ->where('schedules.0.required', 2));
});
