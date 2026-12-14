<?php
/**
 * Sets the plugin's project and API key and adds the blog's origin to the project.
 */

use CalmLens\WordPress\Settings;

$apiKey = (string) getenv('CALMLENS_API_KEY');
$projectId = (string) getenv('CALMLENS_PROJECT_ID');
if ($apiKey === '') {
    WP_CLI::warning('CALMLENS_API_KEY is empty: set it in .env and run `docker compose up` again.');
    return;
}
// The option isn't autoloaded, as the plugin's activation adds it.
update_option(Settings::API_KEY, $apiKey, false);

if (!Settings::isValidProjectId($projectId)) {
    WP_CLI::error('Set CALMLENS_PROJECT_ID in .env.');
}
$origin = untrailingslashit(home_url());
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
$path = '/projects/' . rawurlencode($projectId) . '/settings';
$resource = $request('GET', $path);
$origins = $resource['settings']['origins'] ?? [];
if (!in_array($origin, $origins, true)) {
    $request('PATCH', $path, ['revision' => $resource['revision'], 'settings' => ['origins' => [...$origins, $origin]]]);
}
update_option(Settings::PROJECT_ID, $projectId);
WP_CLI::success("CalmLens Comments uses project $projectId.");
