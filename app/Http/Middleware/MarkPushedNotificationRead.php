<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * A tapped push opens its page with "?notificacao=<id>": the in-app copy is marked read,
 * as if it had been opened from the bell, and the address is cleaned up. The service
 * worker can not send the CSRF token a POST would need.
 */
class MarkPushedNotificationRead
{
    public const PARAMETER = 'notificacao';

    public function handle(Request $request, Closure $next): Response
    {
        $id = $request->query(self::PARAMETER);

        if (! $request->isMethod('GET') || ! is_string($id) || $request->user() === null) {
            return $next($request);
        }

        $request->user()->unreadNotifications()->whereKey($id)->update(['read_at' => now()]);

        $query = $request->query();
        unset($query[self::PARAMETER]);

        return redirect()->to($request->url().($query === [] ? '' : '?'.http_build_query($query)));
    }
}
