<?php

namespace Drupal\Tests\calmlens\Unit;

use Drupal\calmlens\Moderation\EntityItem;
use Drupal\content_moderation\ContentModerationState;
use Drupal\content_moderation\ModerationInformationInterface;
use Drupal\Core\Entity\EntityTypeInterface;
use Drupal\Core\Field\FieldDefinitionInterface;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\Field\FieldStorageDefinitionInterface;
use Drupal\node\NodeInterface;
use Drupal\workflows\State;
use Drupal\workflows\WorkflowInterface;
use Drupal\workflows\WorkflowTypeInterface;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

final class EntityItemTest extends TestCase
{
    /** @var array<string, mixed> values set on the node */
    private array $set = [];
    private ?bool $publishedFlag = null;

    /**
     * A node with these fields: name => [type, base field?, values].
     *
     * @param array<string, array{string, bool, list<array<string, string>>}> $fields
     */
    private function node(array $fields, string $state = 'published'): NodeInterface&MockObject
    {
        $node = $this->createMock(NodeInterface::class);
        $type = $this->createMock(EntityTypeInterface::class);
        $type->method('getKey')->willReturnMap([['label', 'title']]);
        $node->method('getEntityType')->willReturn($type);
        $definitions = [];
        $lists = [];
        foreach ($fields as $name => [$fieldType, $base, $values]) {
            $storage = $this->createMock(FieldStorageDefinitionInterface::class);
            $storage->method('isBaseField')->willReturn($base);
            $definition = $this->createMock(FieldDefinitionInterface::class);
            $definition->method('getType')->willReturn($fieldType);
            $definition->method('getFieldStorageDefinition')->willReturn($storage);
            $definitions[$name] = $definition;
            $list = $this->createMock(FieldItemListInterface::class);
            $list->method('getValue')->willReturn($values);
            $lists[$name] = $list;
        }
        $stateList = $this->createMock(FieldItemListInterface::class);
        $stateList->method('__get')->willReturnCallback(static fn (string $property) => $property === 'value' ? $state : null);
        $lists['moderation_state'] = $stateList;
        $node->method('getFieldDefinitions')->willReturn($definitions);
        $node->method('get')->willReturnCallback(static fn (string $name) => $lists[$name]);
        $node->method('set')->willReturnCallback(function (string $name, mixed $value) use ($node) {
            $this->set[$name] = $value;
            return $node;
        });
        $node->method('setUnpublished')->willReturnCallback(function () use ($node) {
            $this->publishedFlag = false;
            return $node;
        });
        $node->method('setPublished')->willReturnCallback(function () use ($node) {
            $this->publishedFlag = true;
            return $node;
        });
        return $node;
    }

    /** The editorial workflow's states: draft, published and archived. */
    private function editorial(): ModerationInformationInterface
    {
        $type = $this->createMock(WorkflowTypeInterface::class);
        $states = [
            'draft' => new ContentModerationState(new State($type, 'draft', 'Draft'), false, false),
            'published' => new ContentModerationState(new State($type, 'published', 'Published'), true, true),
            'archived' => new ContentModerationState(new State($type, 'archived', 'Archived'), false, true),
        ];
        $type->method('getStates')->willReturn($states);
        $type->method('hasState')->willReturnCallback(static fn (string $id) => isset($states[$id]));
        $type->method('getState')->willReturnCallback(static fn (string $id) => $states[$id]);
        $workflow = $this->createMock(WorkflowInterface::class);
        $workflow->method('getTypePlugin')->willReturn($type);
        $information = $this->createMock(ModerationInformationInterface::class);
        $information->method('isModeratedEntity')->willReturn(true);
        $information->method('getWorkflowForEntity')->willReturn($workflow);
        return $information;
    }

    public function testTextIsTheLabelAndTextFieldsAsPlainText(): void
    {
        $node = $this->node([
            'title' => ['string', true, [['value' => 'Hello & welcome']]],
            'revision_log' => ['string_long', true, [['value' => 'internal note']]],
            'body' => ['text_with_summary', false, [['value' => '<p>Body &amp; soul</p>', 'summary' => 'Short']]],
            'field_tags' => ['entity_reference', false, [['target_id' => '3']]],
            'field_quotes' => ['string', false, [['value' => 'One'], ['value' => ' ']]],
        ]);
        self::assertSame("Hello & welcome\nBody & soul\nShort\nOne", (new EntityItem($node, null, 'draft'))->text());
    }

    public function testWithoutAWorkflowHoldingUnpublishes(): void
    {
        $item = new EntityItem($this->node([]), null, 'draft');
        $item->hold();
        self::assertFalse($this->publishedFlag);
        $item->release();
        self::assertTrue($this->publishedFlag);
    }

    public function testUnderAWorkflowAnEditIsHeldInTheHeldState(): void
    {
        $item = new EntityItem($this->node([], 'published'), $this->editorial(), 'draft');
        self::assertTrue($item->isPublished());
        $item->hold();
        self::assertSame(['moderation_state' => 'draft'], $this->set);
        self::assertNull($this->publishedFlag);
    }

    public function testUnderAWorkflowPublishedContentIsWithdrawnToAnUnpublishedDefaultState(): void
    {
        $item = new EntityItem($this->node([], 'published'), $this->editorial(), 'draft');
        $item->hold(withdraw: true);
        self::assertSame(['moderation_state' => 'archived'], $this->set);
    }

    public function testUnderAWorkflowReleasingPublishes(): void
    {
        $item = new EntityItem($this->node([], 'draft'), $this->editorial(), 'draft');
        self::assertFalse($item->isPublished());
        $item->release();
        self::assertSame(['moderation_state' => 'published'], $this->set);
    }
}
