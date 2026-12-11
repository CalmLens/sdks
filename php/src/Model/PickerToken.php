<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A read-only token for the media picker to list one site's assets in a browser, and its expiry
 * in Unix milliseconds.
 *
 * @property-read string $token
 * @property-read int $expiresAt
 */
final class PickerToken extends CalmLensObject
{
}
