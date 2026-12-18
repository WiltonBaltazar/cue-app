<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Changes to a published schedule are held and sent together, so three fixes on a Saturday
 * do not become three separate pings; "generated_at" says when the proposal was made.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('schedules', function (Blueprint $table) {
            $table->timestamp('generated_at')->nullable()->after('generation_report');
        });

        Schema::create('schedule_change_notices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('schedule_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->boolean('added');
            $table->string('shift');
            $table->timestamps();

            $table->index(['schedule_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('schedule_change_notices');

        Schema::table('schedules', function (Blueprint $table) {
            $table->dropColumn('generated_at');
        });
    }
};
