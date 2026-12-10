<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A commenter token for the comments widget to sign your user in with, and its expiry in Unix
 * milliseconds.
 *
 * @property-read string $token
 * @property-read int $expiresAt
 */
final class CommenterToken extends CalmLensObject
{
}
