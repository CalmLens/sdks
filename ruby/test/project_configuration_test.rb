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
    stored = mock.uploaders.ensure(uploaders: [{ key: 'a', name: 'A', allowed_content_types: %w[image/* image/*],
                                                 daily_upload_limit: 5, access: 'anyone' }])
    first = stored['uploaders'].first
    assert_equal [%w[image/*], 5, 'anyone'], first.to_h.values_at('allowedContentTypes', 'dailyUploadLimit', 'access')
    assert_match(/\Aupl_/, first['id'])

    mock.uploaders.ensure(uploaders: [{ key: 'b', name: 'B' }])
    assert_equal(%w[a b], mock.uploaders.list.auto_paging_each.map { |item| item['key'] })
    assert_equal(%w[b a], mock.uploaders.list(sort: '-createdAt')['items'].map { |item| item['key'] })

    conflict = assert_raises(CalmLens::Error) { mock.uploaders.ensure(uploaders: [{ key: 'a', name: 'A', revision: 0 }]) }
    assert_equal({ 'key' => 'a', 'revision' => 1 }, conflict.details)
    # A failed batch saves nothing, and a replacement resets what it leaves out.
    assert_raises(CalmLens::Error) do
      mock.uploaders.ensure(uploaders: [{ key: 'c', name: 'C' }, { key: 'a', name: 'A', revision: 9 }])
    end
    assert_equal(%w[a b], mock.uploaders.list.auto_paging_each.map { |item| item['key'] })
    replaced = mock.uploaders.ensure(uploaders: [{ key: 'a', name: 'A' }])['uploaders'].first
    assert_equal [first['id'], 2, nil, 'token'], replaced.to_h.values_at('id', 'revision', 'allowedContentTypes', 'access')
  end

  # A policy keeps `review` on a category's action and on its rules.
  def test_a_policy_keeps_review_on_a_categorys_action_and_on_its_rules
    mock = CalmLens::MockServerClient.new
    categories = mock.policies.create(preset_id: 'general-community').settings.to_h['categorySettings']
    rule = { when: ['spam-promotion'], action: 'block', review: true }
    spam = { action: 'block', allowances: [], restrictions: [rule], review: true }
    settings = mock.policies.create(name: 'Reviewed', settings: { category_settings: categories.merge('spam' => spam) })
                   .settings.category_settings
    assert_equal [true, true], [settings.spam.review, settings.spam.restrictions[0].review]
    assert_nil settings.violence.review
  end

  # Like the API, a patch merges the author rules and signals member by member onto the current
  # settings, defaults included, and nil returns them to their defaults.
  def test_author_rules_and_signals_patch_member_by_member_onto_their_defaults
    mock = CalmLens::MockServerClient.new
    initial = mock.projects.retrieve_settings.to_h['settings']
    assert_equal({ 'enabled' => false, 'strikes' => 3, 'windowDays' => 30, 'status' => 'watched', 'durationDays' => 7 },
                 initial['authorRules'])
    assert_equal({ 'velocity' => { 'enabled' => false, 'uploads' => 30, 'windowMinutes' => 10, 'effect' => 'watch',
                                   'durationDays' => 1 },
                   'repetition' => { 'enabled' => true, 'copies' => 5, 'windowHours' => 24, 'acrossAuthors' => false,
                                     'effect' => 'watch', 'durationDays' => 7 } }, initial['authorSignals'])
    mock.projects.update_settings(settings: { author_rules: { enabled: true, strikes: 2 } })
    patched = mock.projects.update_settings(settings: { author_signals: { velocity: { enabled: true, uploads: 5 } } })
    assert_equal({ 'settings' => { 'authorSignals' => { 'velocity' => { 'enabled' => true, 'uploads' => 5 } } } },
                 mock.requests.last.json)
    expected = JSON.parse(JSON.generate(initial))
    expected['authorRules'].merge!('enabled' => true, 'strikes' => 2)
    expected['authorSignals']['velocity'].merge!('enabled' => true, 'uploads' => 5)
    assert_equal [3, expected], [patched['revision'], patched.to_h['settings']]
    assert_equal [5, 24], [patched.settings.author_signals.velocity.uploads, patched.settings.author_signals.repetition.window_hours]

    cleared = mock.projects.update_settings(settings: { author_rules: nil, author_signals: nil })
    assert_equal [4, initial], [cleared['revision'], cleared.to_h['settings']]
  end

  # Settings and metadata fields share one revision, which only a real change moves.
  def test_settings_and_metadata_fields_share_a_revision_moved_only_by_a_change
    mock = CalmLens::MockServerClient.new
    changed = mock.projects.replace_settings(settings: { block_unmoderated_assets: false, human_review: { allowed_sample_percent: 5 } })
    assert_equal [2, false, 5, 0], [changed['revision'], changed.to_h.dig('settings', 'blockUnmoderatedAssets'),
                                    changed.to_h.dig('settings', 'humanReview', 'allowedSamplePercent'),
                                    changed.to_h.dig('settings', 'humanReview', 'restrictedSamplePercent')]
    same = mock.projects.replace_settings(settings: { block_unmoderated_assets: false, human_review: { allowed_sample_percent: 5 } })
    assert_equal 2, same['revision']
    # Settings left out return to their defaults.
    defaults = mock.projects.replace_settings(settings: {})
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

  def test_uploaders_and_metadata_fields_support_single_item_crud
    mock = CalmLens::MockServerClient.new
    created = mock.uploaders.create(key: 'avatars', name: 'Avatars', access: 'anyone', daily_upload_limit: 50)
    assert_equal ['avatars', 'Avatars', 'anyone', 1],
                 [created.key, created.name, created.access, created.revision]
    assert_equal created.id, mock.uploaders.retrieve(created.id).id

    dup = assert_raises(CalmLens::APIError) do
      mock.uploaders.create(key: 'avatars', name: 'Dup', access: 'anyone', daily_upload_limit: 50)
    end
    assert_equal CalmLens::ErrorCodes::UPLOADER_KEY_TAKEN, dup.code

    updated = mock.uploaders.update(created.id, name: 'Profile Avatars', revision: 1)
    assert_equal ['Profile Avatars', 2], [updated.name, updated.revision]

    field = mock.metadata_fields.create(id: 'score', title: 'Score', type: 'number')
    assert_equal %w[score Score number tag #64748b],
                 [field.id, field.title, field.type, field.icon, field.color]
    assert_equal 'score', mock.metadata_fields.retrieve('score').id
    assert_equal 2, mock.metadata_fields.list.revision

    dup_field = assert_raises(CalmLens::APIError) do
      mock.metadata_fields.create(id: 'score', title: 'Score 2', type: 'number')
    end
    assert_equal CalmLens::ErrorCodes::METADATA_FIELD_ALREADY_EXISTS, dup_field.code

    updated_field = mock.metadata_fields.update('score', title: 'Rating', color: '#2563eb', revision: 2)
    assert_equal ['Rating', '#2563eb', 3], [updated_field.title, updated_field.color, mock.metadata_fields.list.revision]
  end

  def test_retrieve_usage_returns_monthly_and_yearly_totals
    now_ms = Time.utc(2026, 10, 15, 12, 0, 0).to_i * 1000
    mock = CalmLens::MockServerClient.new(now: -> { now_ms })
    mock.assets.classify(name: 'note.txt', content: { plain_text: 'hi', type: 'text/plain' })

    month = mock.projects.retrieve_usage
    assert_equal ['month', Time.utc(2026, 10, 1).to_i * 1000, (Time.utc(2026, 11, 1).to_i * 1000) - 1, now_ms],
                 [month.period.kind, month.period.start, month.period.end, month.updated_at]
    text_meter = month.meters.find { |item| item.meter == 'text_classification_tokens' }
    assert_equal [1, [{ 'date' => '2026-10-15', 'quantity' => 1 }]], [text_meter.quantity, text_meter.daily.map(&:to_h)]

    year = mock.projects.retrieve_usage(period: 'year')
    assert_equal ['year', Time.utc(2025, 10, 15).to_i * 1000, now_ms],
                 [year.period.kind, year.period.start, year.period.end]
  end
end
