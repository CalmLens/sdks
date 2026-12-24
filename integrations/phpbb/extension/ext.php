<?php

namespace calmlens\calmlens;

/** The CalmLens extension: enableable on phpBB 3.3 with PHP 8.2 or later. */
class ext extends \phpbb\extension\base
{
    public function is_enableable()
    {
        // Up to 0.62.1 the extension was calmlens/moderation, which owns the same table and settings.
        if ($this->container->get('ext.manager')->is_configured('calmlens/moderation')) {
            return ['Disable the older "CalmLens moderation" extension and delete its data first. Note its settings: deleting the data removes them.'];
        }
        return PHP_VERSION_ID >= 80200
            && phpbb_version_compare($this->container->get('config')['version'], '3.3.0', '>=');
    }
}
