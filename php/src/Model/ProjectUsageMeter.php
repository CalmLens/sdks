<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * Totals and daily breakdown for one usage meter.
 *
 * @property-read 'website_ingestion'|'link_check'|'text_classification_tokens'|'image_classification'|'asset_search'|'asset_media_search_indexing'|'asset_read'|'asset_storage_mb_hours'|'image_transformed'|'ocr_classification'|'person_detection'|'face_detection'|'stream_encoding_minutes'|'comment_thread_load' $meter
 * @property-read int|float $quantity
 * @property-read list<ProjectUsageDailyPoint> $daily
 */
final class ProjectUsageMeter extends CalmLensObject
{
    protected const FIELDS = [
        'daily' => [ProjectUsageDailyPoint::class],
    ];
}
