<?php

use App\Models\User;
use App\Notifications\SwapRequested;
use Tests\Fixtures\ExampleNotification;

function inboxWith(int $count): User
{
    $user = User::factory()->create();

    for ($i = 0; $i < $count; $i++) {
        $user->notify(new ExampleNotification("Aviso {$i}"));
    }

    return $user;
}

test('all notifications can be marked read at once, only your own', function () {
    $user = inboxWith(3);
    $other = inboxWith(2);

    $this->actingAs($user)->postJson(route('app-api.notifications.read-all'))->assertNoContent();

    expect($user->unreadNotifications()->count())->toBe(0)
        ->and($other->unreadNotifications()->count())->toBe(2);
});

test('a read notification can be marked unread again', function () {
    $user = inboxWith(1);
    $notification = $user->notifications()->firstOrFail();
    $notification->markAsRead();

    $this->actingAs($user)->postJson(route('app-api.notifications.unread', $notification->id))->assertNoContent();

    expect($user->unreadNotifications()->count())->toBe(1);
});

test('someone else\'s notification can not be marked unread', function () {
    $owner = inboxWith(1);
    $notification = $owner->notifications()->firstOrFail();
    $notification->markAsRead();

    $this->actingAs(User::factory()->create())
        ->postJson(route('app-api.notifications.unread', $notification->id))
        ->assertNotFound();
});

test('the list can show only unread notifications, 20 a page', function () {
    $user = inboxWith(22);
    $user->notifications()->latest()->first()?->markAsRead();

    $this->actingAs($user)->getJson(route('app-api.notifications.index', ['filtro' => 'por-ler']))
        ->assertOk()
        ->assertJsonCount(20, 'data')
        ->assertJsonPath('nextPage', 2)
        ->assertJsonPath('data.0.readAt', null);

    $this->actingAs($user)->getJson(route('app-api.notifications.index', ['filtro' => 'por-ler', 'page' => 2]))
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('nextPage', null);
});

test('opening a page from a tapped push marks that notification read and cleans the address', function () {
    $user = inboxWith(2);
    $tapped = $user->notifications()->firstOrFail();

    $this->actingAs($user)
        ->get('/notificacoes?notificacao='.$tapped->id.'&mes=2026-12')
        ->assertRedirect('/notificacoes?mes=2026-12');

    expect($tapped->fresh()->read_at)->not->toBeNull()
        ->and($user->unreadNotifications()->count())->toBe(1);
});

test('a tapped push can not mark someone else\'s notification read', function () {
    $owner = inboxWith(1);
    $notification = $owner->notifications()->firstOrFail();

    $this->actingAs(User::factory()->create())->get('/notificacoes?notificacao='.$notification->id)->assertRedirect('/notificacoes');

    expect($notification->fresh()->read_at)->toBeNull();
});

test('the notifications page opens for volunteers and coordinators', function () {
    $this->actingAs(User::factory()->coordinator()->create())->get('/notificacoes')->assertOk();
});

test('a swap request opens that request on the swaps page', function () {
    expect((new SwapRequested('Ana', 'Dom 3/01', false, 42))->url())->toBe('/trocas#troca-42');
});
