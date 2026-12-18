import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { NotificationCenter } from '@/components/app/notification-center';
import type { AppNotificationItem } from '@/hooks/use-notifications';

vi.mock('@inertiajs/react', () => ({
    Link: ({
        href,
        children,
        ...props
    }: {
        href: string | { url: string };
        children: ReactNode;
    }) => (
        <a href={typeof href === 'string' ? href : href.url} {...props}>
            {children}
        </a>
    ),
}));

vi.mock('@/hooks/use-push-subscription', () => ({
    usePushSubscription: () => ({
        state: 'subscribed',
        busy: false,
        subscribe: vi.fn(),
    }),
}));

const center = vi.hoisted(() => ({
    notifications: [] as AppNotificationItem[],
    unreadCount: 0,
    markRead: vi.fn(),
    markUnread: vi.fn(),
    markAllRead: vi.fn(),
}));

vi.mock('@/hooks/use-notifications', () => ({
    useNotifications: () => ({
        ...center,
        isLoading: false,
        isError: false,
        retry: vi.fn(),
        hasMore: false,
        loadMore: vi.fn(),
        loadingMore: false,
        markingAll: false,
    }),
}));

const now = Date.now();
const item = (
    id: string,
    minutesAgo: number,
    read: boolean,
    type = 'swap_requested',
): AppNotificationItem => ({
    id,
    type,
    title: `Aviso ${id}`,
    body: 'Celeste procura quem a substitua',
    url: `/trocas#troca-${id}`,
    readAt: read ? new Date(now).toISOString() : null,
    createdAt: new Date(now - minutesAgo * 60_000).toISOString(),
});

describe('NotificationCenter', () => {
    beforeEach(() => {
        center.notifications = [
            item('a', 5, false),
            item('b', 60 * 24 * 10, true, 'event_cancelled'),
        ];
        center.unreadCount = 1;
        center.markRead.mockReset();
        center.markUnread.mockReset();
        center.markAllRead.mockReset();
    });

    it('marks unread rows for screen readers and groups them by day', async () => {
        const { container } = render(<NotificationCenter variant="page" />);

        expect(
            screen.getByRole('link', { name: /Por ler:\s*Aviso a/ }),
        ).toHaveAttribute('href', '/trocas#troca-a');
        expect(
            within(
                screen.getByRole('region', { name: 'Anteriores' }),
            ).getByText('Aviso b'),
        ).toBeInTheDocument();
        expect(screen.getByText('há 5 min')).toBeInTheDocument();
        expect(await axe(container)).toHaveNoViolations();
    });

    it('marks everything read in one tap', async () => {
        const user = userEvent.setup();
        render(<NotificationCenter variant="page" />);

        await user.click(
            screen.getByRole('button', { name: 'Marcar todas como lidas' }),
        );

        expect(center.markAllRead).toHaveBeenCalledOnce();
    });

    it('can not mark all read when nothing is unread', () => {
        center.unreadCount = 0;
        render(<NotificationCenter variant="page" />);

        expect(
            screen.getByRole('button', { name: 'Marcar todas como lidas' }),
        ).toBeDisabled();
    });

    it('opening an unread notification marks it read', async () => {
        const user = userEvent.setup();
        render(<NotificationCenter variant="page" />);

        await user.click(screen.getByRole('link', { name: /Aviso a/ }));

        expect(center.markRead).toHaveBeenCalledWith('a');
    });
});
