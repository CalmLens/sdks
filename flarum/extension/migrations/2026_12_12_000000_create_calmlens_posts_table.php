<?php

declare(strict_types=1);

use Flarum\Database\Migration;
use Illuminate\Database\Schema\Blueprint;

return Migration::createTable('calmlens_posts', function (Blueprint $table) {
    $table->unsignedInteger('post_id')->primary();
    $table->mediumText('parts');
    $table->boolean('held')->default(false);
});
