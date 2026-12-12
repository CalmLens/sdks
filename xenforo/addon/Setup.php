<?php

declare(strict_types=1);

namespace CalmLens\Moderation;

use XF\AddOn\AbstractSetup;
use XF\Db\Schema\Create;

/** Creates and removes the table that keeps each checked post's CalmLens parts. */
class Setup extends AbstractSetup
{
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
