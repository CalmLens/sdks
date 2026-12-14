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
    assert_equal 1, mock.projects.import_discussions(posts: [line])['imported']
    authors = mock.authors.list(email: 'guest@example.com').items
    actual = authors.map { |a| [a.author_id.start_with?('athr_'), a.profile&.name] }
    assert_equal [[true, 'Guest']], actual
    error = assert_raises(CalmLens::APIError) do
      mock.projects.import_discussions(posts: [line.merge(id: 'c2', author: { name: 'Nobody' })])
    end
    assert_equal([['posts.0.author.id', 'validation/invalid-value']],
                 error.details['issues'].map { |issue| issue.values_at('path', 'code') })
  end

  def test_sites_handle_attachment_settings
    mock = CalmLens::MockServerClient.new
    resource = mock.project_settings.retrieve
    assert_nil resource.attachment_uploader_id
    assert_nil resource.avatar_uploader_id
    assert_equal false, resource.settings.discussions.attachments
    assert_equal true,
                 mock.project_settings.update(settings: { discussions: { attachments: true } }).settings.discussions.attachments
    assert_equal true,
                 mock.project_settings.update(settings: { discussions: { attachments: true } }).settings.discussions.attachments

    bad = assert_raises(CalmLens::APIError) do
      mock.project_settings.update(settings: { discussions: { attachments: 'yes' } })
    end
    issues = bad.details['issues'].map { |issue| issue.values_at('path', 'code') }
    assert_equal [['settings.discussions.attachments', 'validation/invalid-type']], issues

    mock.project_settings.update(settings: { discussions: { close_after_days: 7 } })
    assert_equal 7, mock.project_settings.retrieve.settings.discussions.close_after_days
    cleared = mock.project_settings.update(settings: { discussions: { close_after_days: nil } })
    assert_nil cleared.settings.discussions.close_after_days
  end

  def test_site_theme_palettes_are_validated_and_replaced_whole
    mock = CalmLens::MockServerClient.new
    theme = mock.project_settings.update(settings: { theme: { dark: { primary: ' #A1B2C3 ', surface: nil } } }).settings.theme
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
      bad = assert_raises(CalmLens::APIError) { mock.project_settings.update(settings: { theme: value }) }
      assert_includes bad.details['issues'].map { |issue| issue.values_at('path', 'code') }, [path, code], value.inspect
    end
    assert_equal '#A1B2C3', mock.project_settings.retrieve.settings.theme.dark.primary

    reset_theme = mock.project_settings.update(
      settings: { theme: { dark: { primary: nil, surface: nil }, radius: nil, font_family: nil } }
    ).settings.theme
    assert_equal({ 'primary' => nil, 'surface' => nil }, reset_theme.dark.to_h)
    assert_nil reset_theme.radius
    assert_nil reset_theme.font_family
  end

  def test_discussion_imports_validate_attachments
    mock = CalmLens::MockServerClient.new
    mock.project_settings.retrieve
    base = { id: 'c1', thread: { key: 'post-1' }, body: 'Look', created_at: 1_700_000_000_000,
             author: { id: 'u-1', name: 'Ada' } }
    urls = (0...4).map { |n| { url: "https://example.com/#{n}.jpg" } }
    assert_equal 1, mock.projects.import_discussions(posts: [base.merge(attachments: urls)])['imported']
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
        mock.projects.import_discussions(posts: [base.merge(id: 'c2', attachments: attachments)])
      end
      issues = error.details['issues'].map { |issue| issue.values_at('path', 'code') }
      assert_equal [[expected_path, expected_code]], issues
    end
  end
end
