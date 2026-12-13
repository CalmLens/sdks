<?php

declare(strict_types=1);

// The release build (scripts/build-forum-plugin.mjs) moves the extension's bundled packages under
// CalmLensVendor\, so the newer Guzzle and PSR HTTP packages the SDK needs never meet the older ones
// phpBB 3.3 ships. The SDK and the shared forum logic keep their CalmLens\ namespace.
return [
    'prefix' => 'CalmLensVendor',
    'exclude-namespaces' => ['CalmLens'],
];
