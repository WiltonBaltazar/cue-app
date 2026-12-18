<?php

namespace App\Notifications;

/**
 * To each volunteer of a schedule taken back to draft right after publishing: their shifts
 * may still change, and they are told again when it is published. Follows the "Alterações aos
 * turnos" preference.
 */
class ScheduleUnpublished extends AppNotification
{
    public function __construct(public string $period) {}

    public static function type(): string
    {
        return 'assignment_changed';
    }

    public function title(): string
    {
        return 'Escala em revisão';
    }

    public function body(): string
    {
        return "A escala de {$this->period} voltou a ser revista e os turnos ainda podem mudar. Será avisado quando for publicada de novo.";
    }

    public function url(): string
    {
        return '/minha-escala';
    }
}
