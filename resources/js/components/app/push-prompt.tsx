import { BellPlus, BellRing, Share, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { usePushSubscription } from '@/hooks/use-push-subscription';
import { cn } from '@/lib/utils';

async function enablePush(subscribe: () => Promise<boolean>): Promise<void> {
    if (await subscribe()) {
        toast.success('Notificações activadas neste dispositivo.');
    } else {
        toast.error(
            'Não foi possível activar as notificações. Verifique as permissões do navegador.',
        );
    }
}

const DISMISS_KEY = 'cue.push-prompt.dismissed-until';
const DISMISS_DAYS = 30;

function dismissedUntil(): number {
    try {
        return Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    } catch {
        return 0;
    }
}

/**
 * Invites the user to turn on push on this device (contracts/notifications.md
 * `pushPrompt`). On iPhone/iPad in Safari it explains how to add the app to the
 * home screen first, since push only works there. "Agora não" hides it for 30 days.
 */
export function PushPrompt({ className }: { className?: string }) {
    const { state, busy, subscribe } = usePushSubscription();
    const [hidden, setHidden] = useState(() => dismissedUntil() > Date.now());

    if (hidden || (state !== 'available' && state !== 'needs-install')) {
        return null;
    }

    const dismiss = () => {
        try {
            localStorage.setItem(
                DISMISS_KEY,
                String(Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000),
            );
        } catch {
            // Private mode: hide for this visit only.
        }

        setHidden(true);
    };

    const enable = () => void enablePush(subscribe);

    return (
        <section
            aria-labelledby="push-prompt-title"
            className={cn(
                'relative flex gap-3 rounded-xl border bg-muted/40 p-4 pr-12',
                className,
            )}
        >
            <BellRing
                className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                aria-hidden="true"
            />
            <div className="space-y-2">
                <p id="push-prompt-title" className="font-medium">
                    Receba os avisos da escala
                </p>
                {state === 'needs-install' ? (
                    <p className="text-sm text-muted-foreground">
                        No iPhone, as notificações só funcionam com a Cue App no
                        ecrã principal. Toque em{' '}
                        <Share
                            className="inline size-4 align-text-bottom"
                            aria-label="Partilhar"
                        />{' '}
                        e depois em <strong>Adicionar ao ecrã principal</strong>
                        . Abra a app a partir do ícone e active aqui as
                        notificações.
                    </p>
                ) : (
                    <>
                        <p className="text-sm text-muted-foreground">
                            Novas escalas, lembretes dos seus turnos e pedidos
                            de troca, mesmo com a app fechada.
                        </p>
                        <Button
                            className="min-h-11"
                            disabled={busy}
                            onClick={enable}
                        >
                            Activar notificações
                        </Button>
                    </>
                )}
            </div>
            <Button
                variant="ghost"
                size="icon"
                className="absolute top-2 right-2 size-11"
                onClick={dismiss}
                aria-label="Agora não"
            >
                <X aria-hidden="true" />
            </Button>
        </section>
    );
}

/**
 * One line at the top of the notifications list: turns on push on this device, still
 * there after the prompt was dismissed. Shown only while push can be turned on.
 */
export function PushOffer({ className }: { className?: string }) {
    const { state, busy, subscribe } = usePushSubscription();

    if (state !== 'available') {
        return null;
    }

    return (
        <div
            className={cn(
                'flex items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2',
                className,
            )}
        >
            <BellPlus
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
            />
            <p className="mr-auto text-sm">
                Receba-as também com a app fechada.
            </p>
            <Button
                size="sm"
                variant="outline"
                className="min-h-9"
                disabled={busy}
                onClick={() => void enablePush(subscribe)}
            >
                Activar
            </Button>
        </div>
    );
}
