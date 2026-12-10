#!/bin/sh
# Installs WordPress, seeds synthetic posts, users and comments once, then activates and sets up
# the CalmLens Comments plugin from the environment on every start.
set -eu

until [ -f /var/www/html/wp-config.php ] && wp db check >/dev/null 2>&1; do
  sleep 1
done

if ! wp core is-installed 2>/dev/null; then
  wp core install --url="$WORDPRESS_URL" --title="The Calm Courier" --admin_user=admin \
    --admin_password="$WORDPRESS_ADMIN_PASSWORD" --admin_email=admin@example.com --skip-email
  wp rewrite structure '/%postname%/'
  # Twenty Twenty shows each post's comment count on the post list.
  wp theme install twentytwenty --activate
  wp post delete 1 --force
  wp eval-file /setup/seed.php
fi

wp plugin is-active calmlens-comments || wp plugin activate calmlens-comments
wp eval-file /setup/configure.php
echo "WordPress is ready at $WORDPRESS_URL (sign in at $WORDPRESS_URL/wp-login.php)."
