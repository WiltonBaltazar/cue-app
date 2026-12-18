import { Link } from '@inertiajs/react';
import { Bell } from 'lucide-react';
import { useState } from 'react';
import { NotificationCenter } from '@/components/app/notification-center';
import { Button } from '@/components/ui/button';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { useNotifications } from '@/hooks/use-notifications';
import { cn } from '@/lib/utils';
import { index as notificationsPage } from '@/routes/notifications';

/**
 * The header bell with the unread count. On phones it opens the notifications page, like
 * other mobile apps; on wider screens a side panel with the same inbox.
 */
export function NotificationBell({ className }: { className?: string }) {
    const [open, setOpen] = useState(false);
    const isMobile = useIsMobile();
    const { unreadCount } = useNotifications({ listEnabled: false });

    const label =
        unreadCount > 0
            ? `Notificações, ${unreadCount} por ler`
            : 'Notificações';

    const icon = (
        <>
            <Bell className="size-5" aria-hidden="true" />
            {unreadCount > 0 && (
                <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-semibold text-white tabular-nums ring-2 ring-background"
                >
                    {unreadCount > 99 ? '99+' : unreadCount}
                </span>
            )}
        </>
    );

    if (isMobile) {
        return (
            <Button
                variant="ghost"
                size="icon"
                className={cn('relative size-11', className)}
                asChild
            >
                <Link href={notificationsPage()} aria-label={label}>
                    {icon}
                </Link>
            </Button>
        );
    }

    return (
        <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className={cn('relative size-11', className)}
                    aria-label={label}
                >
                    {icon}
                </Button>
            </SheetTrigger>
            <SheetContent
                side="right"
                className="flex w-full flex-col gap-0 p-0 sm:max-w-md"
            >
                <SheetHeader className="px-4 pt-4 pb-2">
                    <SheetTitle>Notificações</SheetTitle>
                    <SheetDescription className="sr-only">
                        As suas notificações, das mais recentes para as mais
                        antigas.
                    </SheetDescription>
                </SheetHeader>
                <NotificationCenter
                    variant="panel"
                    onNavigate={() => setOpen(false)}
                />
            </SheetContent>
        </Sheet>
    );
}
