<?php

declare(strict_types=1);

use Flarum\Database\Migration;
use Illuminate\Database\Schema\Blueprint;

// The table stays when the extension's older package, calmlens/flarum-moderation, is replaced by this one.
return Migration::createTableIfNotExists('calmlens_posts', function (Blueprint $table) {
    $table->unsignedInteger('post_id')->primary();
    $table->mediumText('parts');
    $table->boolean('held')->default(false);
});
