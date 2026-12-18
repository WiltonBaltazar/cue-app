import { Head } from '@inertiajs/react';
import { NotificationCenter } from '@/components/app/notification-center';
import { index } from '@/routes/notifications';

/**
 * Every notification, for coordinators and volunteers alike. The bell opens this page on
 * phones; on wider screens it is "Ver todas as notificações" from the side panel.
 */
export default function NotificationsIndex() {
    return (
        <>
            <Head title="Notificações" />

            <div className="mx-auto w-full max-w-2xl py-4">
                <NotificationCenter variant="page" />
            </div>
        </>
    );
}

NotificationsIndex.layout = {
    breadcrumbs: [{ title: 'Notificações', href: index() }],
};
