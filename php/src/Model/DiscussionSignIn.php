<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * How authors sign in: with your site's own sign-in (an author token) and by email.
 *
 * @property-read bool $sso
 * @property-read bool $email
 */
final class DiscussionSignIn extends CalmLensObject
{
}
