<?php
/**
 * Seeds synthetic users, posts and WordPress comments for the import to bring into CalmLens. Run
 * once, by setup.sh, with `wp eval-file`.
 */

$password = (string) getenv('WORDPRESS_ADMIN_PASSWORD');
$users = [];
foreach ([
    ['ada', 'Ada Park', 'author'],
    ['sam', 'Sam Rivera', 'subscriber'],
] as [$login, $name, $role]) {
    $users[$login] = wp_insert_user([
        'user_login' => $login,
        'user_pass' => $password,
        'user_email' => $login . '@example.com',
        'display_name' => $name,
        'role' => $role,
    ]);
}

$days = static fn (int $days): string => gmdate('Y-m-d H:i:s', time() - $days * DAY_IN_SECONDS);
$posts = [];
foreach ([
    'river' => ['Volunteers clear two miles of the river path', "Forty volunteers spent Saturday morning clearing fallen branches and litter from the river path between the old mill and the footbridge.\n\nThe council says the path's lighting will be repaired next month.", 9],
    'library' => ['The library opens on Sundays from next month', "The central library will open from 11am to 4pm on Sundays, starting on the first Sunday of next month.\n\nThe extra hours are funded for a year and will be reviewed in the autumn.", 5],
    'market' => ['A new farmers market comes to Station Square', "Station Square will host a farmers market every second Saturday, with around twenty stalls selling local produce, bread and plants.\n\nThe first market is this weekend.", 1],
] as $key => [$title, $content, $age]) {
    $posts[$key] = wp_insert_post([
        'post_title' => $title,
        'post_content' => wpautop($content),
        'post_status' => 'publish',
        'post_author' => $users['ada'],
        'post_date_gmt' => $days($age),
        'post_date' => get_date_from_gmt($days($age)),
        'comment_status' => 'open',
    ], true);
}

$comment = static function (array $fields) use ($days): int {
    $user = isset($fields['user']) ? get_userdata($fields['user']) : null;
    $date = $days($fields['age']);
    return (int) wp_insert_comment([
        'comment_post_ID' => $fields['post'],
        'comment_parent' => $fields['parent'] ?? 0,
        'user_id' => $user ? $user->ID : 0,
        'comment_author' => $user ? $user->display_name : $fields['name'],
        'comment_author_email' => $user ? $user->user_email : ($fields['email'] ?? ''),
        'comment_content' => $fields['content'],
        'comment_approved' => $fields['approved'] ?? 1,
        'comment_date_gmt' => $date,
        'comment_date' => get_date_from_gmt($date),
    ]);
};

$first = $comment(['post' => $posts['river'], 'name' => 'Morgan Lee', 'email' => 'morgan@example.com', 'content' => 'Thanks to everyone who came along. The path by the mill looks so much better.', 'age' => 8]);
$comment(['post' => $posts['river'], 'parent' => $first, 'user' => $users['ada'], 'content' => 'Glad it went well! We will run another session in the spring.', 'age' => 7]);
$comment(['post' => $posts['river'], 'parent' => $first, 'name' => 'Priya Shah', 'email' => 'priya@example.com', 'content' => 'Count me in for the next one.', 'age' => 7]);
// Unapproved: the import leaves it out, as WordPress doesn't show it.
$comment(['post' => $posts['river'], 'name' => 'Spam Bot', 'email' => 'bot@example.com', 'content' => 'Cheap watches at example.com', 'age' => 6, 'approved' => 0]);
$comment(['post' => $posts['library'], 'name' => 'Jo Evans', 'email' => 'jo@example.com', 'content' => 'Sunday opening will make a real difference for families.', 'age' => 4]);
$comment(['post' => $posts['library'], 'user' => $users['sam'], 'content' => '<p>Will the cafe be open on Sundays too?</p>', 'age' => 3]);

echo "Seeded 3 posts, 2 users and 6 WordPress comments.\n";
