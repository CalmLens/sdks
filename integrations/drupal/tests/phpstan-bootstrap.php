<?php

// Drupal's own autoloader maps each module's namespace; composer.json's autoload-dev maps the
// core modules this module uses, and these are the constants Drupal's bootstrap defines.
if (!defined('DRUPAL_ROOT')) {
    define('DRUPAL_ROOT', dirname(__DIR__) . '/vendor/drupal/core');
}
