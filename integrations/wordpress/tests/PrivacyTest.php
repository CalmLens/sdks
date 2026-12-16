<?php

namespace CalmLens\WordPress\Tests;

use CalmLens\WordPress\Plugin;
use CalmLens\WordPress\Privacy;
use CalmLens\WordPress\Settings;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/FakeWordPress.php';

final class PrivacyTest extends TestCase
{
    protected function setUp(): void
    {
        FakeWordPress::reset();
    }

    public function testRegistersWordPressPrivacyExporterAndEraserHooks(): void
    {
        Plugin::register();

        $hooks = array_column(FakeWordPress::$filters, 'callback', 'hook');
        self::assertSame([Privacy::class, 'registerExporters'], $hooks['wp_privacy_personal_data_exporters'] ?? null);
        self::assertSame([Privacy::class, 'registerErasers'], $hooks['wp_privacy_personal_data_erasers'] ?? null);

        $exporters = Privacy::registerExporters([]);
        $erasers = Privacy::registerErasers([]);
        self::assertSame([Privacy::class, 'exportPersonalData'], $exporters['calmlens-comments']['callback']);
        self::assertSame([Privacy::class, 'erasePersonalData'], $erasers['calmlens-comments']['callback']);
    }

    public function testReturnsEmptyPayloadsWithoutApiCallsWhenUnconfigured(): void
    {
        FakeWordPress::$options = [];

        $exported = Privacy::exportPersonalData('ada@example.com');
        $erased = Privacy::erasePersonalData('ada@example.com');

        self::assertSame(['data' => [], 'done' => true], $exported);
        self::assertSame([
            'items_removed' => false,
            'items_retained' => false,
            'messages' => [],
            'done' => true,
        ], $erased);
        self::assertSame([], FakeWordPress::$remoteRequests);
    }

    public function testFailedLookupOrExportStopsWordPressFromReportingAnEmptyExport(): void
    {
        FakeWordPress::$options[Settings::API_KEY] = 'clsk_test_secret';
        $denied = ['response' => ['code' => 403], 'body' => '{"code":"permission/denied"}'];
        FakeWordPress::$remoteHandler = static fn (): array => $denied;
        $result = Privacy::exportPersonalData('ada@example.com');
        self::assertInstanceOf(\WP_Error::class, $result);
        self::assertSame('calmlens_author_lookup_failed', $result->get_error_code());

        FakeWordPress::$remoteHandler = static fn (string $url): array => str_contains($url, '/authors?email=')
            ? ['response' => ['code' => 200], 'body' => '{"items":[{"authorId":"athr_guest"}]}']
            : $denied;
        $result = Privacy::exportPersonalData('ada@example.com');
        self::assertInstanceOf(\WP_Error::class, $result);
        self::assertSame('calmlens_author_export_failed', $result->get_error_code());
    }

    public function testExportsProfileCommentsAndLikesAcrossMatchedAuthors(): void
    {
        FakeWordPress::$options[Settings::API_KEY] = 'clsk_test_secret';
        $user = new \WP_User();
        $user->ID = 7;
        $user->user_email = 'ada@example.com';
        FakeWordPress::$usersByEmail['ada@example.com'] = $user;

        FakeWordPress::$remoteHandler = static function (string $url, array $args): array {
            if (str_contains($url, '/authors?email=')) {
                return [
                    'response' => ['code' => 200],
                    'body' => json_encode([
                        'items' => [
                            ['authorId' => 'wp-user-7'],
                            ['authorId' => 'athr_guest'],
                        ],
                        'hasMore' => false,
                        'nextCursor' => null,
                    ], JSON_THROW_ON_ERROR),
                ];
            }
            if (str_ends_with($url, '/authors/wp-user-7/export')) {
                return [
                    'response' => ['code' => 200],
                    'body' => json_encode([
                        'author' => [
                            'authorId' => 'wp-user-7',
                            'firstSeenAt' => 1700000000000,
                            'lastSeenAt' => 1700001000000,
                            'profile' => [
                                'name' => 'Ada',
                                'email' => 'ada@example.com',
                                'avatarUrl' => 'https://cdn.example/avatar.png',
                                'replyEmails' => true,
                            ],
                        ],
                        'posts' => [
                            [
                                'id' => 'post_1',
                                'threadKey' => '42',
                                'threadUrl' => 'https://blog.example.com/?p=42',
                                'body' => 'Hello world',
                                'status' => 'published',
                                'createdAt' => 1700000500000,
                            ],
                        ],
                        'likes' => [
                            [
                                'postId' => 'post_9',
                                'createdAt' => 1700000600000,
                            ],
                        ],
                    ], JSON_THROW_ON_ERROR),
                ];
            }
            if (str_ends_with($url, '/authors/athr_guest/export')) {
                return [
                    'response' => ['code' => 404],
                    'body' => '{"code":"author/not-found","message":"Not found"}',
                ];
            }
            return ['response' => ['code' => 500], 'body' => '{}'];
        };

        $result = Privacy::exportPersonalData('Ada@Example.com');

        self::assertTrue($result['done']);
        self::assertCount(3, $result['data']);
        self::assertSame('calmlens-author-wp-user-7', $result['data'][0]['item_id']);
        self::assertSame('calmlens-comment-post_1', $result['data'][1]['item_id']);
        self::assertSame('calmlens-like-post_9', $result['data'][2]['item_id']);
        $postFields = array_column($result['data'][1]['data'], 'value', 'name');
        self::assertSame('Hello world', $postFields['Comment']);
        self::assertSame('https://blog.example.com/?p=42', $postFields['Thread']);
    }

    public function testErasesAuthorDataAndHandlesMissingAuthorsOrApiErrors(): void
    {
        FakeWordPress::$options[Settings::API_KEY] = 'clsk_test_secret';
        $user = new \WP_User();
        $user->ID = 12;
        $user->user_email = 'missing@example.com';
        FakeWordPress::$usersByEmail['missing@example.com'] = $user;

        $deleted = [];
        FakeWordPress::$remoteHandler = static function (string $url, array $args) use (&$deleted): array {
            if (str_contains($url, 'missing%40example.com')) {
                return ['response' => ['code' => 200], 'body' => '{"items":[],"hasMore":false,"nextCursor":null}'];
            }
            if ($args['method'] === 'DELETE' && str_ends_with($url, '/authors/wp-user-12')) {
                return ['response' => ['code' => 404], 'body' => '{"code":"author/not-found","message":"Not found"}'];
            }
            if (str_contains($url, 'ada%40example.com')) {
                return [
                    'response' => ['code' => 200],
                    'body' => '{"items":[{"authorId":"athr_1"}],"hasMore":false,"nextCursor":null}',
                ];
            }
            if ($args['method'] === 'DELETE' && str_ends_with($url, '/authors/athr_1')) {
                $deleted[] = $url;
                return ['response' => ['code' => 200], 'body' => '{}'];
            }
            if (str_contains($url, 'fail%40example.com')) {
                return ['response' => ['code' => 500], 'body' => '{"code":"server/error","message":"Down"}'];
            }
            return ['response' => ['code' => 404], 'body' => '{"code":"author/not-found"}'];
        };

        $missing = Privacy::erasePersonalData('missing@example.com');
        self::assertSame(['items_removed' => false, 'items_retained' => false, 'messages' => [], 'done' => true], $missing);

        $erased = Privacy::erasePersonalData('ada@example.com');
        self::assertSame(['items_removed' => true, 'items_retained' => false, 'messages' => [], 'done' => true], $erased);
        self::assertCount(1, $deleted);

        $failed = Privacy::erasePersonalData('fail@example.com');
        self::assertFalse($failed['items_removed']);
        self::assertTrue($failed['items_retained']);
        self::assertTrue($failed['done']);
        self::assertNotEmpty($failed['messages']);
    }
}
