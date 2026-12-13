<?php

namespace calmlens\moderation;

/** The CalmLens moderation extension: enableable on phpBB 3.3 with PHP 8.2 or later. */
class ext extends \phpbb\extension\base
{
    public function is_enableable()
    {
        return PHP_VERSION_ID >= 80200
            && phpbb_version_compare($this->container->get('config')['version'], '3.3.0', '>=');
    }
}
