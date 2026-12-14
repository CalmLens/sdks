<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * A signed `clct_…` client token from `clientTokens->sign`, and its expiry in Unix milliseconds.
 *
 * @property-read string $token
 * @property-read int $expiresAt
 */
final class ClientToken extends CalmLensObject
{
}
