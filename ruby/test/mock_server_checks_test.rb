# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'
require 'stringio'

# What the mock refuses as the API and CDN do, now that the client sends these requests as given.
class MockServerChecksTest < Minitest::Test
  MIB = 1024 * 1024

  def refusal(&)
    error = assert_raises(CalmLens::Error, &)
    [error.code, error.status, error.details]
  end

  def test_uploads_over_the_limit_for_one_request_or_for_parts_are_refused
    mock = CalmLens::MockServerClient.new(part_size_bytes: 64 * MIB)
    image = refusal { mock.assets.create(name: 'x.png', content: { data: 'x'.b * ((10 * MIB) + 1), type: 'image/png' }) }
    assert_equal ['upload/too-large', 413, { 'limitBytes' => 10 * MIB, 'source' => 'plan' }], image
    pdf = refusal do
      mock.assets.create(name: 'x.pdf', part: { data: 'x'.b * 5 * MIB, type: 'application/pdf' }, total_size_in_bytes: 2001 * MIB)
    end
    assert_equal ['upload/too-large', 413, { 'limitBytes' => 2000 * MIB, 'source' => 'plan' }], pdf
    assert_empty mock.state.assets
    mock.assets.create(name: 'x.png', content: { data: 'x'.b * 10 * MIB, type: 'image/png' })
    assert_equal 1, mock.state.assets.size
  end

  def test_a_first_part_numbered_after_one_and_a_declared_size_that_isnt_the_payloads_are_refused
    mock = CalmLens::MockServerClient.new
    later = refusal { mock.assets.create(name: 'x.mp4', part: { data: 'x'.b * MIB, type: 'video/mp4', part_number: 2 }) }
    assert_equal ['upload/use-upload-part', 409], later.take(2)
    declared = refusal do
      mock.assets.create(name: 'x.txt', part: { plain_text: 'hello', type: 'text/plain', size_in_bytes: 3, is_final: true })
    end
    assert_equal ['upload-payload/invalid', 400], declared.take(2)
    assert_empty mock.state.assets
  end

  def test_text_of_only_whitespace_and_an_upload_without_a_name_are_refused_by_the_schema
    mock = CalmLens::MockServerClient.new
    blank = refusal { mock.text.classify(text: " \n ") }
    assert_equal ['validation/invalid-request', 400, [%w[content.plainText validation/invalid-format]]],
                 [*blank.take(2), blank[2]['issues'].map { |issue| issue.values_at('path', 'code') }]
    unnamed = refusal { mock.assets.create(content: { plain_text: 'hello' }) }
    assert_equal([%w[name validation/invalid-type]], unnamed[2]['issues'].map { |issue| issue.values_at('path', 'code') })
  end

  def test_an_asset_update_with_a_field_it_does_not_take_is_refused_and_changes_nothing
    mock = CalmLens::MockServerClient.new
    asset = mock.assets.create(name: 'note.txt', content: { plain_text: 'hello' })
    unknown = refusal { mock.assets.update(asset['id'], name: 'renamed.txt', request_options: { extra_body: { folderId: nil } }) }
    assert_equal ['validation/invalid-request', 400, [['', 'validation/unknown-field']]],
                 [*unknown.take(2), unknown[2]['issues'].map { |issue| issue.values_at('path', 'code') }]
    assert_equal 'note.txt', mock.assets.retrieve(asset['id']).name
  end

  def test_the_cdn_refuses_a_region_that_isnt_a_country_and_a_signed_url_lasting_over_a_day
    mock = CalmLens::MockServerClient.new
    asset = mock.assets.create(name: 'note.txt', content: { plain_text: 'hello' }, visibility: 'public')
    url = mock.cdn.get_asset_url(asset_id: asset['id'])
    region = refusal { mock.cdn.get_asset_info(url, viewer_claims: { region: 'XX' }) }
    assert_equal ['viewer-claims/invalid', 400], region.take(2)
    # A country is read as the viewer's region, not refused.
    assert_equal mock.cdn.get_asset_info(url)['availability'], mock.cdn.get_asset_info(url, viewer_claims: { region: 'GB' })['availability']
    signed = mock.cdn.sign_asset_url(asset_id: asset['id'], expires_in: (24 * 60 * 60) + 120)
    response = mock.fetch_cdn(signed['url'])
    assert_equal [403, 'signed-url/invalid', { 'maxExpiresInSeconds' => 86_400 }],
                 [response.status, *JSON.parse(response.body).values_at('code', 'details')]
  end

  def test_a_client_token_lasting_over_an_hour_or_expired_is_refused
    now = 1_700_000_000_000
    api_key = CalmLens::MockServerClient.create_api_key
    mock = CalmLens::MockServerClient.new(api_key: api_key, now: -> { now })
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'avatars', name: 'Avatars', access: 'token' }])['uploaders'][0]
    expired = CalmLens::MockServerClient.sign_client_token(
      api_key,
      { project_id: mock.project_id, upload: { uploader_id: uploader['id'] }, expires_in: 600 },
      now: now - 700_000
    )['token']
    assert_equal ['client-token/expired', nil],
                 refusal { mock.receive_uploader_upload(uploader['id'], 'hi', name: 'a.txt', client_token: expired) }.values_at(0, 2)
    long_lived = CalmLens::MockServerClient.sign_client_token(
      api_key,
      { project_id: mock.project_id, upload: { uploader_id: uploader['id'] }, expires_in: 3600 },
      now: now + 120_000
    )['token']
    refused = refusal { mock.receive_uploader_upload(uploader['id'], 'hi', name: 'a.txt', client_token: long_lived) }
    assert_equal ['client-token/invalid', { 'maxExpiresInSeconds' => 3600 }], refused.values_at(0, 2)
    assert_empty mock.state.assets
  end

  def test_an_imported_guest_with_only_an_email_is_an_author_by_that_email
    mock = CalmLens::MockServerClient.new
    line = { id: 'c1', thread: { key: 'post-1' }, body: 'Hello', created_at: 1_700_000_000_000,
             author: { name: 'Guest', email: 'Guest@Example.com' } }
    assert_equal 1, mock.discussions.import(posts: [line])['imported']
    authors = mock.authors.list(email: 'guest@example.com').items
    actual = authors.map { |a| [a.author_id.start_with?('athr_'), a.profile&.name] }
    assert_equal [[true, 'Guest']], actual
    error = assert_raises(CalmLens::APIError) do
      mock.discussions.import(posts: [line.merge(id: 'c2', author: { name: 'Nobody' })])
    end
    assert_equal([['posts.0.author.id', 'validation/invalid-value']],
                 error.details['issues'].map { |issue| issue.values_at('path', 'code') })
  end

  def test_sites_handle_attachment_settings
    mock = CalmLens::MockServerClient.new
    resource = mock.projects.retrieve_settings
    assert_nil resource.attachment_uploader_id
    assert_nil resource.avatar_uploader_id
    assert_equal false, resource.settings.discussions.attachments
    assert_equal true,
                 mock.projects.update_settings(settings: { discussions: { attachments: true } }).settings.discussions.attachments
    assert_equal true,
                 mock.projects.update_settings(settings: { discussions: { attachments: true } }).settings.discussions.attachments

    bad = assert_raises(CalmLens::APIError) do
      mock.projects.update_settings(settings: { discussions: { attachments: 'yes' } })
    end
    issues = bad.details['issues'].map { |issue| issue.values_at('path', 'code') }
    assert_equal [['settings.discussions.attachments', 'validation/invalid-type']], issues

    mock.projects.update_settings(settings: { discussions: { close_after_days: 7 } })
    assert_equal 7, mock.projects.retrieve_settings.settings.discussions.close_after_days
    cleared = mock.projects.update_settings(settings: { discussions: { close_after_days: nil } })
    assert_nil cleared.settings.discussions.close_after_days
  end

  def test_site_theme_palettes_are_validated_and_replaced_whole
    mock = CalmLens::MockServerClient.new
    theme = mock.projects.update_settings(settings: { theme: { dark: { primary: ' #A1B2C3 ', surface: nil } } }).settings.theme
    assert_equal({ 'primary' => '#A1B2C3', 'surface' => nil }, theme.dark.to_h)
    assert_equal({ 'primary' => nil, 'surface' => nil }, theme.light.to_h)

    [
      [{ dark: { primary: '#a1b2c3', surface: '#12345' } }, 'settings.theme.dark.surface', 'validation/invalid-format'],
      [{ light: { primary: '#a1b2c3' } }, 'settings.theme.light.surface', 'validation/invalid-type'],
      [{ light: { primary: 1, surface: nil } }, 'settings.theme.light.primary', 'validation/invalid-type'],
      [{ dark: { primary: nil, surface: nil, background: nil } }, 'settings.theme.dark', 'validation/unknown-field'],
      [{ dark: 'black' }, 'settings.theme.dark', 'validation/invalid-type'],
      [{ background: '#ffffff' }, 'settings.theme', 'validation/unknown-field']
    ].each do |value, path, code|
      bad = assert_raises(CalmLens::APIError) { mock.projects.update_settings(settings: { theme: value }) }
      assert_includes bad.details['issues'].map { |issue| issue.values_at('path', 'code') }, [path, code], value.inspect
    end
    assert_equal '#A1B2C3', mock.projects.retrieve_settings.settings.theme.dark.primary

    reset_theme = mock.projects.update_settings(
      settings: { theme: { dark: { primary: nil, surface: nil }, radius: nil, font_family: nil } }
    ).settings.theme
    assert_equal({ 'primary' => nil, 'surface' => nil }, reset_theme.dark.to_h)
    assert_nil reset_theme.radius
    assert_nil reset_theme.font_family
  end

  def test_discussion_imports_validate_attachments
    mock = CalmLens::MockServerClient.new
    mock.projects.retrieve_settings
    base = { id: 'c1', thread: { key: 'post-1' }, body: 'Look', created_at: 1_700_000_000_000,
             author: { id: 'u-1', name: 'Ada' } }
    urls = (0...4).map { |n| { url: "https://example.com/#{n}.jpg" } }
    assert_equal 1, mock.discussions.import(posts: [base.merge(attachments: urls)])['imported']
    post = mock.posts.list.items.first
    assert_equal [], post.attachments
    assert_equal [], mock.authors.export(post.author.author_id).posts.first.attachments

    [
      ['not-a-list', 'posts.0.attachments', 'validation/invalid-type'],
      [(0...5).map { |n| { url: "https://example.com/#{n}.jpg" } }, 'posts.0.attachments', 'validation/too-big'],
      [['https://example.com/0.jpg'], 'posts.0.attachments.0', 'validation/invalid-type'],
      [[{ url: 'https://example.com/0.jpg', extra: 1 }], 'posts.0.attachments.0', 'validation/unknown-field'],
      [[{}], 'posts.0.attachments.0.url', 'validation/invalid-type'],
      [[{ url: nil }], 'posts.0.attachments.0.url', 'validation/invalid-type'],
      [[{ url: 'ftp://example.com/0.jpg' }], 'posts.0.attachments.0.url', 'validation/invalid-format']
    ].each do |attachments, expected_path, expected_code|
      error = assert_raises(CalmLens::APIError) do
        mock.discussions.import(posts: [base.merge(id: 'c2', attachments: attachments)])
      end
      issues = error.details['issues'].map { |issue| issue.values_at('path', 'code') }
      assert_equal [[expected_path, expected_code]], issues
    end
  end

  def test_test_inputs_accept_symbol_presets_and_signals
    assert_equal CalmLens::TestInputs.for_signal('clean'), CalmLens::TestInputs.for_signal(:clean)
    assert_equal CalmLens::TestInputs.for_signal('harassment.insult'), CalmLens::TestInputs.for_signal(:limited)
    assert_equal CalmLens::TestInputs::PRESETS[:adult_face], CalmLens::TestInputs.for_signal(:adult_face)
    assert_equal CalmLens::TestInputs.for_signal('violence', 'image'), CalmLens::TestInputs.for_signal(:violence, :image)

    key = 'a' * 32
    assert_equal CalmLens::TestInputs.generate_text_code('harassment.insult', key),
                 CalmLens::TestInputs.generate_text_code(:limited, key)
    assert_equal CalmLens::TestInputs.generate_compact_code('violence', key),
                 CalmLens::TestInputs.generate_compact_code(:violence, key)
    assert_equal CalmLens::TestInputs.generate_media_code('violence', key),
                 CalmLens::TestInputs.generate_media_code(:violence, key)
    assert_equal CalmLens::TestInputs.paint_image('clean', key).png,
                 CalmLens::TestInputs.paint_image(:clean, key).png
  end

  def test_cdn_normalizes_leading_at_in_lens
    now = 1_700_000_000_000
    mock = CalmLens::MockServerClient.new(now: -> { now })
    bare = mock.cdn.get_asset_url(asset_id: 'ast_1', lens: 'thumb')
    prefixed = mock.cdn.get_asset_url(asset_id: 'ast_1', lens: '@thumb')
    assert_equal bare, prefixed
    assert_operator bare, :end_with?, '/rendered/@thumb'

    bare_signed = mock.cdn.sign_asset_url(asset_id: 'ast_1', lens: 'thumb', expires_in: 60)
    at_signed = mock.cdn.sign_asset_url(asset_id: 'ast_1', lens: '@thumb', expires_in: 60)
    assert_equal bare_signed.url, at_signed.url

    ['@', ''].each do |bad|
      err = assert_raises(CalmLens::InvalidArgumentError) { mock.cdn.get_asset_url(asset_id: 'ast_1', lens: bad) }
      assert_equal 'sdk/invalid-argument', err.code
      sign_err = assert_raises(CalmLens::InvalidArgumentError) { mock.cdn.sign_asset_url(asset_id: 'ast_1', lens: bad) }
      assert_equal 'sdk/invalid-argument', sign_err.code
    end
  end

  def test_bundle_aggregates_child_decisions_and_regions
    moderate = lambda do |input|
      if input.asset.name == 'bad.png'
        CalmLens::MockDecision.of('blocked').flag('sexual', 0.91).region('DE', 'purged', 'de-netzwerk')
      else
        CalmLens::MockDecision.of('allowed').region('DE', 'limited', 'de-soft')
      end
    end

    mock = CalmLens::MockServerClient.new(moderate: moderate)
    bundle = mock.assets.create(type: 'bundle', name: 'post')
    mock.assets.create(parent_id: bundle.id, name: 'ok.png', content: { data: 'ok', type: 'image/png' })
    mock.assets.create(parent_id: bundle.id, name: 'bad.png', content: { data: 'bad', type: 'image/png' })
    mock.assets.complete_bundle(bundle.id)

    settled = mock.complete_processing(bundle.id)
    assert_equal 'blocked', settled.classification.moderation.decision
    assert_equal ['sexual'], settled.classification.moderation.flagged_categories
    assert_equal([%w[DE purged]], settled.classification.moderation.regions.map { |r| [r.region, r.status] })

    auto_mock = CalmLens::MockServerClient.new(complete_processing: true, moderate: moderate)
    auto_bundle = auto_mock.assets.create(type: 'bundle', name: 'post')
    auto_mock.assets.create(parent_id: auto_bundle.id, name: 'ok.png', content: { data: 'ok', type: 'image/png' })
    auto_mock.assets.create(parent_id: auto_bundle.id, name: 'bad.png', content: { data: 'bad', type: 'image/png' })
    done = auto_mock.assets.complete_bundle(auto_bundle.id)
    assert_equal 'blocked', done.classification.moderation.decision
    assert_equal ['sexual'], done.classification.moderation.flagged_categories
  end

  def test_bundle_propagates_child_pending_review
    review_moderate = lambda do |input|
      case input.asset.name
      when 'sampled.png' then CalmLens::MockDecision.of('allowed').pending_review('sampled')
      when 'uncertain_profanity.png' then CalmLens::MockDecision.of('limited').pending_review('uncertain', ['profanity'])
      when 'uncertain_violence.png' then CalmLens::MockDecision.of('limited').pending_review('uncertain', ['violence'])
      else CalmLens::MockDecision.of('allowed')
      end
    end
    review_mock = CalmLens::MockServerClient.new(moderate: review_moderate)
    sampled_bundle = review_mock.assets.create(type: 'bundle', name: 'sampled')
    review_mock.assets.create(parent_id: sampled_bundle.id, name: 'sampled.png', content: { data: 's', type: 'image/png' })
    review_mock.assets.create(parent_id: sampled_bundle.id, name: 'clean.png', content: { data: 'c', type: 'image/png' })
    review_mock.assets.complete_bundle(sampled_bundle.id)
    sampled_done = review_mock.complete_processing(sampled_bundle.id)
    assert_equal 'sampled', sampled_done.classification.moderation.pending_review.reason
    assert_equal [], sampled_done.classification.moderation.pending_review.uncertain_categories

    uncertain_bundle = review_mock.assets.create(type: 'bundle', name: 'uncertain')
    review_mock.assets.create(parent_id: uncertain_bundle.id, name: 'sampled.png', content: { data: 's', type: 'image/png' })
    review_mock.assets.create(parent_id: uncertain_bundle.id, name: 'uncertain_profanity.png', content: { data: 'p', type: 'image/png' })
    review_mock.assets.create(parent_id: uncertain_bundle.id, name: 'uncertain_violence.png', content: { data: 'v', type: 'image/png' })
    review_mock.assets.complete_bundle(uncertain_bundle.id)
    uncertain_done = review_mock.complete_processing(uncertain_bundle.id)
    assert_equal 'limited', uncertain_done.classification.moderation.decision
    assert_equal 'uncertain', uncertain_done.classification.moderation.pending_review.reason
    assert_equal %w[violence profanity], uncertain_done.classification.moderation.pending_review.uncertain_categories
  end

  def test_threads_list_keys_and_import_thread_status
    mock = CalmLens::MockServerClient.new
    mock.discussions.import(posts: [
                              { id: 'p1', thread: { key: 'alpha', status: 'closed' },
                                author: { id: 'u1', name: 'A' }, body: 'one', created_at: 1_700_000_000_000 },
                              { id: 'p2', thread: { key: 'beta' },
                                author: { id: 'u1', name: 'A' }, body: 'two', created_at: 1_700_000_001_000 },
                              { id: 'p3', thread: { key: 'gamma', status: 'open' },
                                author: { id: 'u1', name: 'A' }, body: 'three', created_at: 1_700_000_002_000 }
                            ])
    page = mock.threads.list(keys: %w[alpha gamma])
    assert_equal({ 'gamma' => 'open', 'alpha' => 'closed' }, page.items.to_h { |t| [t.key, t.status] })
    assert_equal({ 'keys' => 'alpha,gamma' }, mock.requests.last.query)
    assert_equal [['public', []]], page.items.map { |t| [t.visibility, t.members] }.uniq
  end

  def test_thread_conflicts_name_the_thread_and_check_privacy_before_the_revision
    mock = CalmLens::MockServerClient.new
    chat = mock.threads.create(key: 'chat-1', visibility: 'private', members: %w[ada ben])
    mock.threads.create(key: 'chat-2', visibility: 'private', members: %w[ada])
    article = mock.threads.create(key: 'article-1')
    error = assert_raises(CalmLens::Error) { mock.threads.create(key: 'chat-1') }
    assert_equal ['thread/already-exists', chat.id], [error.code, error.details['threadId']]
    error = assert_raises(CalmLens::Error) { mock.threads.update(article.id, members: ['ada'], revision: 9) }
    assert_equal 'thread/not-private', error.code
    error = assert_raises(CalmLens::Error) { mock.threads.update(chat.id, members: ['ada'], revision: 9) }
    assert_equal 'thread/changed', error.code
    cursor = mock.threads.list(member_id: 'ada', page_size: 1).next_cursor
    assert_equal [chat.id], mock.threads.list(member_id: 'ada', page_size: 1, cursor: cursor).items.map(&:id)
    error = assert_raises(CalmLens::Error) { mock.threads.list(member_id: 'ben', page_size: 1, cursor: cursor) }
    assert_equal 'cursor/invalid', error.code
  end
end
