import { describe, expect, it } from 'vitest';
import {
    dayGroup,
    formatAgo,
    formatDate,
    formatDateTime,
    formatLongDate,
    formatPhone,
    formatTime,
} from '@/lib/format';

// 2026-11-02 05:30 UTC is 07:30 in Maputo (UTC+2, no DST).
const MONDAY_MORNING_UTC = '2026-11-02T05:30:00Z';

describe('format', () => {
    it('shows times in Africa/Maputo regardless of the device time zone', () => {
        expect(formatTime(MONDAY_MORNING_UTC)).toBe('07:30');
        expect(formatDateTime(MONDAY_MORNING_UTC)).toBe('02/11/2026, 07:30');
    });

    it('moves late-night UTC times to the next local day', () => {
        expect(formatDate('2026-11-01T23:30:00Z')).toBe('02/11/2026');
    });

    it('writes long dates in European Portuguese', () => {
        expect(formatLongDate(MONDAY_MORNING_UTC)).toBe(
            'segunda-feira, 2 de novembro de 2026',
        );
    });

    it('groups Mozambican phone numbers and leaves others alone', () => {
        expect(formatPhone('+258841234567')).toBe('+258 84 123 4567');
        expect(formatPhone('+351912345678')).toBe('+351912345678');
    });

    it('says how long ago like a messaging app, in Maputo days', () => {
        // Monday 2 Nov 2026, 10:00 in Maputo.
        const now = new Date('2026-11-02T08:00:00Z');

        expect(formatAgo('2026-11-02T07:59:40Z', now)).toBe('agora');
        expect(formatAgo('2026-11-02T07:55:00Z', now)).toBe('há 5 min');
        expect(formatAgo('2026-11-02T05:00:00Z', now)).toBe('há 3 h');
        expect(formatAgo('2026-11-01T15:15:00Z', now)).toBe('ontem, 17:15');
        expect(formatAgo('2026-10-29T10:00:00Z', now)).toBe(
            'quinta-feira, 12:00',
        );
        expect(formatAgo('2026-10-20T10:00:00Z', now)).toBe('20/10');
    });

    it('groups notifications under today, yesterday, this week and older', () => {
        const now = new Date('2026-11-02T08:00:00Z');

        expect(dayGroup('2026-11-01T22:30:00Z', now)).toBe('Hoje');
        expect(dayGroup('2026-11-01T10:00:00Z', now)).toBe('Ontem');
        expect(dayGroup('2026-10-28T10:00:00Z', now)).toBe('Esta semana');
        expect(dayGroup('2026-10-20T10:00:00Z', now)).toBe('Anteriores');
    });
});
