<?php

declare(strict_types=1);

namespace CalmLens\Model;

use CalmLens\CalmLensObject;

/**
 * How commenters sign in: with your site's own sign-in (a commenter token) and by email.
 *
 * @property-read bool $sso
 * @property-read bool $email
 */
final class CommentSignIn extends CalmLensObject
{
}
