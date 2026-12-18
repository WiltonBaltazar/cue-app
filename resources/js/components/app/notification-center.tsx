import { Link } from '@inertiajs/react';
import {
    ArrowLeftRight,
    Bell,
    CalendarCheck,
    CalendarClock,
    CalendarX,
    CheckCheck,
    Clock,
    EllipsisVertical,
    Settings,
    ShieldAlert,
    TriangleAlert,
    UserCheck,
    UserPlus,
    UserX,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { PushOffer } from '@/components/app/push-prompt';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type {
    AppNotificationItem,
    NotificationFilter,
} from '@/hooks/use-notifications';
import { useNotifications } from '@/hooks/use-notifications';
import { dayGroup, formatAgo, formatDateTime } from '@/lib/format';
import type { DayGroup } from '@/lib/format';
import { cn } from '@/lib/utils';
import { edit as notificationSettings } from '@/routes/notification-preferences';
import { index as notificationsPage } from '@/routes/notifications';

/** An icon and tone per kind, so a swap request does not look like a reminder. */
const KINDS: Record<string, { icon: LucideIcon; tone?: 'alert' | 'warn' }> = {
    schedule_published: { icon: CalendarCheck },
    assignment_changed: { icon: CalendarClock },
    shift_check: { icon: Clock },
    shift_reminder: { icon: Clock },
    swap_requested: { icon: ArrowLeftRight },
    swap_accepted: { icon: ArrowLeftRight },
    swap_decided: { icon: ArrowLeftRight },
    event_cancelled: { icon: CalendarX, tone: 'alert' },
    replacement_needed: { icon: UserX, tone: 'alert' },
    availability_conflict: { icon: TriangleAlert, tone: 'warn' },
    registration_submitted: { icon: UserPlus },
    registration_decided: { icon: UserCheck },
    data_removal_requested: { icon: ShieldAlert, tone: 'warn' },
};

const GROUPS: DayGroup[] = ['Hoje', 'Ontem', 'Esta semana', 'Anteriores'];

function grouped(
    items: AppNotificationItem[],
): { group: DayGroup; items: AppNotificationItem[] }[] {
    return GROUPS.map((group) => ({
        group,
        items: items.filter(
            (item) =>
                (item.createdAt ? dayGroup(item.createdAt) : 'Anteriores') ===
                group,
        ),
    })).filter(({ items }) => items.length > 0);
}

function Row({
    item,
    onOpen,
    onToggleRead,
}: {
    item: AppNotificationItem;
    onOpen: () => void;
    onToggleRead: () => void;
}) {
    const unread = item.readAt === null;
    const kind = KINDS[item.type ?? ''] ?? { icon: Bell };
    const Icon = kind.icon;

    return (
        <li
            className={cn(
                'group/row relative flex items-start gap-1 transition-colors',
                unread ? 'bg-primary/5' : 'hover:bg-muted/50',
            )}
        >
            <Link
                href={item.url}
                onClick={onOpen}
                className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
            >
                <span
                    className={cn(
                        'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full',
                        kind.tone === 'alert'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                            : kind.tone === 'warn'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-muted text-muted-foreground',
                    )}
                    aria-hidden="true"
                >
                    <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                        <span
                            className={cn(
                                'text-sm',
                                unread
                                    ? 'font-semibold text-foreground'
                                    : 'font-medium text-foreground/80',
                            )}
                        >
                            {unread && (
                                <span className="sr-only">Por ler: </span>
                            )}
                            {item.title}
                        </span>
                        {item.createdAt && (
                            <time
                                dateTime={item.createdAt}
                                title={formatDateTime(item.createdAt)}
                                className={cn(
                                    'shrink-0 text-xs tabular-nums',
                                    unread
                                        ? 'font-medium text-primary'
                                        : 'text-muted-foreground',
                                )}
                            >
                                {formatAgo(item.createdAt)}
                            </time>
                        )}
                    </span>
                    <span
                        className={cn(
                            'mt-0.5 line-clamp-2 block text-sm',
                            unread
                                ? 'text-foreground/80'
                                : 'text-muted-foreground',
                        )}
                    >
                        {item.body}
                    </span>
                </span>
            </Link>
            <div className="flex shrink-0 flex-col items-center gap-1 py-2 pr-2">
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="size-11 text-muted-foreground"
                            aria-label={`Mais acções: ${item.title}`}
                        >
                            <EllipsisVertical aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={onToggleRead}>
                            {unread
                                ? 'Marcar como lida'
                                : 'Marcar como não lida'}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                {unread && (
                    <span
                        className="size-2.5 rounded-full bg-primary"
                        aria-hidden="true"
                    />
                )}
            </div>
        </li>
    );
}

/**
 * The notification inbox, in the desktop panel and on its own page (phones). Unread rows
 * are tinted with a dot; items are grouped by day with an icon per kind; one tap marks all
 * read, and each row can be marked read or unread without opening it.
 */
export function NotificationCenter({
    variant,
    onNavigate,
}: {
    variant: 'panel' | 'page';
    onNavigate?: () => void;
}) {
    const [filter, setFilter] = useState<NotificationFilter>('all');
    const center = useNotifications({ listEnabled: true, filter });

    const open = (item: AppNotificationItem) => {
        if (item.readAt === null) {
            center.markRead(item.id);
        }

        onNavigate?.();
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="space-y-3 border-b px-4 pb-3">
                <div className="flex items-center gap-2">
                    {variant === 'page' ? (
                        <h1 className="mr-auto text-2xl font-semibold">
                            Notificações
                        </h1>
                    ) : (
                        <span className="mr-auto" />
                    )}
                    <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-11"
                        disabled={center.unreadCount === 0 || center.markingAll}
                        onClick={center.markAllRead}
                    >
                        <CheckCheck aria-hidden="true" />
                        Marcar todas como lidas
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-11"
                        asChild
                    >
                        <Link
                            href={notificationSettings()}
                            aria-label="Definições das notificações"
                            title="Definições das notificações"
                            onClick={onNavigate}
                        >
                            <Settings aria-hidden="true" />
                        </Link>
                    </Button>
                </div>
                <ToggleGroup
                    type="single"
                    variant="outline"
                    value={filter}
                    onValueChange={(value) =>
                        value && setFilter(value as NotificationFilter)
                    }
                    aria-label="Mostrar"
                    className="w-full"
                >
                    <ToggleGroupItem value="all" className="min-h-11 flex-1">
                        Todas
                    </ToggleGroupItem>
                    <ToggleGroupItem value="unread" className="min-h-11 flex-1">
                        Por ler
                        {center.unreadCount > 0 && (
                            <span className="ml-1.5 rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
                                {center.unreadCount}
                            </span>
                        )}
                    </ToggleGroupItem>
                </ToggleGroup>
                <PushOffer />
            </div>

            <div
                className={cn(
                    'min-h-0 flex-1',
                    variant === 'panel' && 'overflow-y-auto overscroll-contain',
                )}
            >
                {center.isLoading && (
                    <p className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
                        <Spinner /> A carregar…
                    </p>
                )}

                {center.isError && (
                    <div
                        role="alert"
                        className="space-y-3 p-8 text-center text-sm"
                    >
                        <p>Não foi possível carregar as notificações.</p>
                        <Button
                            variant="outline"
                            className="min-h-11"
                            onClick={center.retry}
                        >
                            Tentar de novo
                        </Button>
                    </div>
                )}

                {!center.isLoading &&
                    !center.isError &&
                    center.notifications.length === 0 && (
                        <div className="space-y-1 p-8 text-center">
                            <Bell
                                className="mx-auto size-6 text-muted-foreground"
                                aria-hidden="true"
                            />
                            <p className="font-medium">
                                {filter === 'unread'
                                    ? 'Está tudo lido.'
                                    : 'Ainda não tem notificações.'}
                            </p>
                            <p className="text-sm text-muted-foreground">
                                Novas escalas, lembretes e pedidos de troca
                                aparecem aqui.
                            </p>
                        </div>
                    )}

                {grouped(center.notifications).map(({ group, items }) => (
                    <section key={group} aria-label={group}>
                        <h2 className="sticky top-0 z-10 bg-background/95 px-4 py-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur">
                            {group}
                        </h2>
                        <ul className="divide-y">
                            {items.map((item) => (
                                <Row
                                    key={item.id}
                                    item={item}
                                    onOpen={() => open(item)}
                                    onToggleRead={() =>
                                        item.readAt === null
                                            ? center.markRead(item.id)
                                            : center.markUnread(item.id)
                                    }
                                />
                            ))}
                        </ul>
                    </section>
                ))}

                {center.hasMore && (
                    <div className="p-4 text-center">
                        <Button
                            variant="outline"
                            className="min-h-11"
                            disabled={center.loadingMore}
                            onClick={center.loadMore}
                        >
                            {center.loadingMore && <Spinner />}
                            Ver mais antigas
                        </Button>
                    </div>
                )}
            </div>

            {variant === 'panel' && (
                <div className="border-t p-2 text-center">
                    <Button variant="ghost" className="min-h-11 w-full" asChild>
                        <Link href={notificationsPage()} onClick={onNavigate}>
                            Ver todas as notificações
                        </Link>
                    </Button>
                </div>
            )}
        </div>
    );
}
