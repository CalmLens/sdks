<?php

declare(strict_types=1);

// The release build (scripts/build-forum-plugin.mjs) moves the extension's bundled packages under
// CalmLensVendor\, so the newer Guzzle and PSR HTTP packages the SDK needs never meet the older ones
// Flarum 2.0 requires. The SDK and the shared forum logic keep their CalmLens\ namespace.
return [
    'prefix' => 'CalmLensVendor',
    'exclude-namespaces' => ['CalmLens'],
];
