<?php

declare(strict_types=1);

namespace CalmLens\CalmLens;

use XF\AddOn\AbstractSetup;
use XF\Db\Schema\Create;

/** Creates and removes the table that keeps each checked post's CalmLens parts. */
class Setup extends AbstractSetup
{
    /** Up to 0.62.1 the add-on was CalmLens/Moderation, which owns the same table, options and route. */
    public function checkRequirements(&$errors = [], &$warnings = [])
    {
        if (\XF::em()->find('XF:AddOn', 'CalmLens/Moderation')) {
            $errors[] = 'Uninstall the older "CalmLens moderation" add-on first. Note its options: uninstalling removes them.';
        }
    }

    public function install(array $stepParams = [])
    {
        $this->schemaManager()->createTable(Forum::TABLE, function (Create $table) {
            $table->addColumn('post_id', 'int')->unsigned();
            $table->addColumn('parts', 'mediumtext');
            $table->addColumn('held', 'tinyint')->setDefault(0);
            $table->addPrimaryKey('post_id');
        });
    }

    public function upgrade(array $stepParams = [])
    {
    }

    public function uninstall(array $stepParams = [])
    {
        $this->schemaManager()->dropTable(Forum::TABLE);
    }
}
