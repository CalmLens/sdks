# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

# What the shared contract fixtures don't reach: Ruby's snake_case definitions, and the in-memory
# API's replace, ordering and revision rules for project configuration.
class ProjectConfigurationTest < Minitest::Test
  # Snake_case option names reach the API inside each definition, and a conflict names the stored revision.
  def test_uploaders_take_snake_case_definitions_and_iterate_oldest_first
    clock = 0
    mock = CalmLens::MockServerClient.new(now: -> { clock += 1 })
    site = mock.sites.create(name: 'Site', origins: [])['id']
    stored = mock.uploaders.ensure(uploaders: [{ key: 'a', site_id: site, name: 'A', allowed_content_types: %w[image/* image/*],
                                                 daily_upload_limit: 5, access: 'anyone' }])
    first = stored['uploaders'].first
    assert_equal [site, %w[image/*], 5, 'anyone'], first.to_h.values_at('siteId', 'allowedContentTypes', 'dailyUploadLimit', 'access')
    assert_match(/\Aupl_/, first['id'])

    mock.uploaders.ensure(uploaders: [{ key: 'b', site_id: site, name: 'B' }])
    assert_equal(%w[a b], mock.uploaders.list.auto_paging_each.map { |item| item['key'] })
    assert_equal(%w[b a], mock.uploaders.list(sort: '-createdAt')['items'].map { |item| item['key'] })

    conflict = assert_raises(CalmLens::Error) { mock.uploaders.ensure(uploaders: [{ key: 'a', site_id: site, name: 'A', revision: 0 }]) }
    assert_equal({ 'key' => 'a', 'revision' => 1 }, conflict.details)
    # A failed batch saves nothing, and a replacement resets what it leaves out.
    assert_raises(CalmLens::Error) do
      mock.uploaders.ensure(uploaders: [{ key: 'c', site_id: site, name: 'C' }, { key: 'a', site_id: site, name: 'A', revision: 9 }])
    end
    assert_equal(%w[a b], mock.uploaders.list.auto_paging_each.map { |item| item['key'] })
    replaced = mock.uploaders.ensure(uploaders: [{ key: 'a', site_id: site, name: 'A' }])['uploaders'].first
    assert_equal [first['id'], 2, nil, 'token'], replaced.to_h.values_at('id', 'revision', 'allowedContentTypes', 'access')
  end

  # Like the API, a patch merges the author rules and signals member by member onto the current
  # settings, defaults included, and nil returns them to their defaults.
  def test_author_rules_and_signals_patch_member_by_member_onto_their_defaults
    mock = CalmLens::MockServerClient.new
    initial = mock.project_settings.get.to_h['settings']
    assert_equal({ 'enabled' => false, 'strikes' => 3, 'windowDays' => 30, 'status' => 'watched', 'durationDays' => 7 },
                 initial['authorRules'])
    assert_equal({ 'velocity' => { 'enabled' => false, 'uploads' => 30, 'windowMinutes' => 10, 'effect' => 'watch',
                                   'durationDays' => 1 },
                   'repetition' => { 'enabled' => true, 'copies' => 5, 'windowHours' => 24, 'acrossAuthors' => false,
                                     'effect' => 'watch', 'durationDays' => 7 } }, initial['authorSignals'])
    mock.project_settings.patch(settings: { author_rules: { enabled: true, strikes: 2 } })
    patched = mock.project_settings.patch(settings: { author_signals: { velocity: { enabled: true, uploads: 5 } } })
    assert_equal({ 'settings' => { 'authorSignals' => { 'velocity' => { 'enabled' => true, 'uploads' => 5 } } } },
                 mock.requests.last.json)
    expected = JSON.parse(JSON.generate(initial))
    expected['authorRules'].merge!('enabled' => true, 'strikes' => 2)
    expected['authorSignals']['velocity'].merge!('enabled' => true, 'uploads' => 5)
    assert_equal [3, expected], [patched['revision'], patched.to_h['settings']]
    assert_equal [5, 24], [patched.settings.author_signals.velocity.uploads, patched.settings.author_signals.repetition.window_hours]

    cleared = mock.project_settings.patch(settings: { author_rules: nil, author_signals: nil })
    assert_equal [4, initial], [cleared['revision'], cleared.to_h['settings']]
  end

  # Settings and metadata fields share one revision, which only a real change moves.
  def test_settings_and_metadata_fields_share_a_revision_moved_only_by_a_change
    mock = CalmLens::MockServerClient.new
    changed = mock.project_settings.update(settings: { block_unmoderated_assets: false, human_review: { allowed_sample_percent: 5 } })
    assert_equal [2, false, 5, 0], [changed['revision'], changed.to_h.dig('settings', 'blockUnmoderatedAssets'),
                                    changed.to_h.dig('settings', 'humanReview', 'allowedSamplePercent'),
                                    changed.to_h.dig('settings', 'humanReview', 'restrictedSamplePercent')]
    same = mock.project_settings.update(settings: { block_unmoderated_assets: false, human_review: { allowed_sample_percent: 5 } })
    assert_equal 2, same['revision']
    # Settings left out return to their defaults.
    defaults = mock.project_settings.update(settings: {})
    assert_equal [3, true], [defaults['revision'], defaults.to_h.dig('settings', 'blockUnmoderatedAssets')]

    user = { id: 'userId', title: 'User', type: 'string', icon: 'user', color: '#2563eb' }
    order = { id: 'orderId', title: 'Order', type: 'string', icon: 'tag', color: '#16a34a' }
    assert_equal 4, mock.metadata_fields.ensure(fields: [user, order])['revision']
    assert_equal 4, mock.metadata_fields.ensure(fields: [order])['revision']
    renamed = mock.metadata_fields.ensure(revision: 4, fields: [user.merge(title: 'Account')])
    assert_equal [5, %w[userId orderId], 'Account'],
                 [renamed['revision'], renamed['fields'].map { |field| field['id'] }, renamed['fields'].first['title']]

    stale = assert_raises(CalmLens::Error) { mock.metadata_fields.delete('orderId', revision: 4) }
    assert_equal CalmLens::ErrorCodes::PROJECT_SETTINGS_REVISION_CONFLICT, stale.code
    assert_nil mock.metadata_fields.delete('orderId', revision: 5)
    left = mock.metadata_fields.list
    assert_equal [6, %w[userId]], [left['revision'], left['fields'].map { |field| field['id'] }]
  end
end
