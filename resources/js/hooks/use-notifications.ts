import { usePage } from '@inertiajs/react';
import {
    useInfiniteQuery,
    useMutation,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import type { InfiniteData } from '@tanstack/react-query';
import { useEffect } from 'react';
import { apiFetch } from '@/lib/query-client';
import {
    index as notificationsIndex,
    read as markReadRoute,
    readAll as markAllReadRoute,
    unread as markUnreadRoute,
    unreadCount as unreadCountRoute,
} from '@/routes/app-api/notifications';

export type AppNotificationItem = {
    id: string;
    type: string | null;
    title: string;
    body: string;
    url: string;
    readAt: string | null;
    createdAt: string | null;
};

type NotificationPage = {
    data: AppNotificationItem[];
    nextPage: number | null;
};

export type NotificationFilter = 'all' | 'unread';

const keys = {
    all: ['notifications'] as const,
    unread: ['notifications', 'unread-count'] as const,
    list: (filter: NotificationFilter) =>
        ['notifications', 'list', filter] as const,
};

type Lists = InfiniteData<NotificationPage, number>;

/** The number on the installed app's icon, where the platform supports it. */
function setAppBadge(count: number): void {
    const nav = navigator as Navigator & {
        setAppBadge?: (count?: number) => Promise<void>;
        clearAppBadge?: () => Promise<void>;
    };

    const request =
        count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.();
    request?.catch(() => undefined);
}

/**
 * In-app notification centre (FR-040). The unread count starts from the shared Inertia
 * prop, is refreshed every minute and whenever a push arrives, and is mirrored on the app
 * icon. Lists load 20 at a time; marking read or unread updates the screen at once.
 */
export function useNotifications({
    listEnabled,
    filter = 'all',
}: {
    listEnabled: boolean;
    filter?: NotificationFilter;
}) {
    const { unreadNotifications } = usePage().props;
    const queryClient = useQueryClient();

    const unread = useQuery({
        queryKey: keys.unread,
        queryFn: () =>
            apiFetch<{ count: number }>(unreadCountRoute().url).then(
                (body) => body.count,
            ),
        initialData: unreadNotifications,
        refetchInterval: 60_000,
    });

    const list = useInfiniteQuery({
        queryKey: keys.list(filter),
        queryFn: ({ pageParam }) =>
            apiFetch<NotificationPage>(
                notificationsIndex({
                    query: {
                        page: pageParam,
                        ...(filter === 'unread' ? { filtro: 'por-ler' } : {}),
                    },
                }).url,
            ),
        initialPageParam: 1,
        getNextPageParam: (last) => last.nextPage ?? undefined,
        enabled: listEnabled,
    });

    // A push for this user arrived: the service worker tells every open window.
    useEffect(() => {
        const worker = navigator.serviceWorker;

        if (!worker) {
            return;
        }

        const onMessage = (event: MessageEvent) => {
            if (event.data?.type === 'notifications:changed') {
                void queryClient.invalidateQueries({ queryKey: keys.all });
            }
        };

        worker.addEventListener('message', onMessage);

        return () => worker.removeEventListener('message', onMessage);
    }, [queryClient]);

    useEffect(() => setAppBadge(unread.data), [unread.data]);

    /** Applies a change to every cached list and to the count, before the server answers. */
    const optimistic = async (
        change: (item: AppNotificationItem) => AppNotificationItem,
        countChange: (count: number) => number,
    ) => {
        await queryClient.cancelQueries({ queryKey: keys.all });

        const snapshot = queryClient.getQueriesData({ queryKey: keys.all });

        queryClient.setQueriesData<Lists>(
            { queryKey: ['notifications', 'list'] },
            (data) =>
                data && {
                    ...data,
                    pages: data.pages.map((page) => ({
                        ...page,
                        data: page.data.map(change),
                    })),
                },
        );
        queryClient.setQueryData<number>(keys.unread, (count) =>
            Math.max(0, countChange(count ?? 0)),
        );

        return { snapshot };
    };

    const rollback = (
        _error: unknown,
        _variables: unknown,
        context?: { snapshot: [readonly unknown[], unknown][] },
    ) => {
        for (const [key, data] of context?.snapshot ?? []) {
            queryClient.setQueryData(key, data);
        }
    };

    const settle = () =>
        void queryClient.invalidateQueries({ queryKey: keys.all });

    const markRead = useMutation({
        mutationFn: (id: string) =>
            apiFetch<void>(markReadRoute(id).url, { method: 'POST' }),
        onMutate: (id) =>
            optimistic(
                (item) =>
                    item.id === id && item.readAt === null
                        ? { ...item, readAt: new Date().toISOString() }
                        : item,
                (count) => count - 1,
            ),
        onError: rollback,
        onSettled: settle,
    });

    const markUnread = useMutation({
        mutationFn: (id: string) =>
            apiFetch<void>(markUnreadRoute(id).url, { method: 'POST' }),
        onMutate: (id) =>
            optimistic(
                (item) => (item.id === id ? { ...item, readAt: null } : item),
                (count) => count + 1,
            ),
        onError: rollback,
        onSettled: settle,
    });

    const markAllRead = useMutation({
        mutationFn: () =>
            apiFetch<void>(markAllReadRoute().url, { method: 'POST' }),
        onMutate: () =>
            optimistic(
                (item) =>
                    item.readAt === null
                        ? { ...item, readAt: new Date().toISOString() }
                        : item,
                () => 0,
            ),
        onError: rollback,
        onSettled: settle,
    });

    return {
        unreadCount: unread.data,
        notifications: list.data?.pages.flatMap((page) => page.data) ?? [],
        isLoading: list.isPending && listEnabled,
        isError: list.isError,
        retry: () => void list.refetch(),
        hasMore: list.hasNextPage,
        loadMore: () => void list.fetchNextPage(),
        loadingMore: list.isFetchingNextPage,
        markRead: markRead.mutate,
        markUnread: markUnread.mutate,
        markAllRead: () => markAllRead.mutate(),
        markingAll: markAllRead.isPending,
    };
}
