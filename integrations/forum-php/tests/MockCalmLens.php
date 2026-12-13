<?php

declare(strict_types=1);

namespace CalmLens\Forum\Tests;

use CalmLens\Testing\MockModerationInput;
use CalmLens\Testing\MockServerClient;

/** An offline CalmLens that blocks content saying "blocked", leaves "pending" undecided and allows the rest. */
final class MockCalmLens
{
    public static function create(): MockServerClient
    {
        return new MockServerClient(moderate: static function (MockModerationInput $input): string {
            $content = $input->content->text ?? $input->content->bytes ?? '';
            return match (true) {
                str_contains($content, 'blocked') => 'blocked',
                str_contains($content, 'pending') => 'pending',
                default => 'allowed',
            };
        });
    }

    /**
     * The bodies of the uploads the client sent, oldest first.
     *
     * @return list<array<string, mixed>>
     */
    public static function uploads(MockServerClient $mock): array
    {
        $bodies = [];
        foreach ($mock->requests() as $request) {
            $body = $request->body();
            if ($request->method === 'POST' && preg_match('#^/projects/[^/]+/assets$#', $request->path) === 1 && is_array($body)) {
                $bodies[] = $body;
            }
        }
        return $bodies;
    }
}
