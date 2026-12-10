<?php
/**
 * Sets the plugin's site ID and API key from the environment, with `wp eval-file`. Without
 * CALMLENS_SITE_ID, it finds or creates a site called "WordPress comments example" for this
 * WordPress site's address in CALMLENS_PROJECT_ID, with the API key.
 */

use CalmLens\WordPress\Settings;

$apiKey = (string) getenv('CALMLENS_API_KEY');
$siteId = (string) getenv('CALMLENS_SITE_ID');
$projectId = (string) getenv('CALMLENS_PROJECT_ID');
if ($apiKey === '') {
    WP_CLI::warning('CALMLENS_API_KEY is empty: set it in .env and run `docker compose up` again.');
    return;
}
// The option isn't autoloaded, as the plugin's activation adds it.
update_option(Settings::API_KEY, $apiKey, false);

if ($siteId === '' && $projectId !== '') {
    $origin = untrailingslashit(home_url());
    $name = 'WordPress comments example';
    $request = static function (string $method, string $path, ?array $body = null) use ($apiKey): array {
        $response = wp_remote_request(Settings::apiUrl() . $path, [
            'method' => $method,
            'headers' => ['X-Api-Key' => $apiKey, 'Accept' => 'application/json', 'Content-Type' => 'application/json'],
            'body' => $body === null ? null : wp_json_encode($body),
            'timeout' => 30,
        ]);
        if (is_wp_error($response)) {
            WP_CLI::error('CalmLens could not be reached: ' . $response->get_error_message());
        }
        $data = json_decode(wp_remote_retrieve_body($response), true);
        if (wp_remote_retrieve_response_code($response) >= 300) {
            WP_CLI::error(sprintf('%s %s failed: %s', $method, $path, $data['code'] ?? wp_remote_retrieve_response_code($response)));
        }
        return $data;
    };
    $site = null;
    $cursor = null;
    do {
        $page = $request('GET', '/projects/' . rawurlencode($projectId) . '/sites' . ($cursor ? '?cursor=' . rawurlencode($cursor) : ''));
        foreach ($page['items'] ?? [] as $item) {
            if (($item['name'] ?? '') === $name) {
                $site = $item;
            }
        }
        $cursor = $page['nextCursor'] ?? null;
    } while ($site === null && $cursor);
    if ($site === null) {
        $site = $request('POST', '/projects/' . rawurlencode($projectId) . '/sites', ['name' => $name, 'origins' => [$origin]]);
        WP_CLI::log("Created the CalmLens site {$site['id']} for $origin.");
    } elseif (!in_array($origin, $site['origins'] ?? [], true)) {
        $site = $request('PATCH', '/sites/' . rawurlencode($site['id']), ['origins' => [...$site['origins'], $origin]]);
    }
    $siteId = $site['id'];
}
if (!Settings::isValidSiteId($siteId)) {
    WP_CLI::error('Set CALMLENS_SITE_ID, or CALMLENS_PROJECT_ID to find or create a site, in .env.');
}
update_option(Settings::SITE_ID, $siteId);
WP_CLI::success("CalmLens Comments uses site $siteId.");
