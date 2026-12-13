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

  def test_an_upload_token_lasting_over_an_hour_is_refused
    mock = CalmLens::MockServerClient.new
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'avatars', name: 'Avatars', access: 'token' }])['uploaders'][0]
    token = mock.upload_tokens.sign(uploader_id: uploader['id'], expires_in: 2 * 60 * 60)['token']
    refused = refusal { mock.receive_uploader_upload(uploader['id'], 'hi', name: 'a.txt', upload_token: token) }
    assert_equal ['upload-token/invalid', { 'maxExpiresInSeconds' => 3600 }], refused.values_at(0, 2)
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
    site = mock.projects.get_platform_settings
    assert_nil site.attachment_uploader_id
    assert_equal false, site.discussions.attachments
    assert_equal true, mock.projects.update_platform_settings(discussions: { attachments: true }).discussions.attachments
    assert_equal true, mock.projects.update_platform_settings(discussions: { attachments: true }).discussions.attachments

    bad = assert_raises(CalmLens::APIError) { mock.projects.update_platform_settings(discussions: { attachments: 'yes' }) }
    issues = bad.details['issues'].map { |issue| issue.values_at('path', 'code') }
    assert_equal [['discussions.attachments', 'validation/invalid-type']], issues
  end

  def test_site_theme_palettes_are_validated_and_replaced_whole
    mock = CalmLens::MockServerClient.new
    theme = mock.projects.update_platform_settings(theme: { dark: { primary: ' #A1B2C3 ', surface: nil } }).theme
    assert_equal({ 'primary' => '#A1B2C3', 'surface' => nil }, theme.dark.to_h)
    assert_equal({ 'primary' => nil, 'surface' => nil }, theme.light.to_h)

    [
      [{ dark: { primary: '#a1b2c3', surface: '#12345' } }, 'theme.dark.surface', 'validation/invalid-format'],
      [{ light: { primary: '#a1b2c3' } }, 'theme.light.surface', 'validation/invalid-type'],
      [{ light: { primary: 1, surface: nil } }, 'theme.light.primary', 'validation/invalid-type'],
      [{ dark: { primary: nil, surface: nil, background: nil } }, 'theme.dark', 'validation/unknown-field'],
      [{ dark: 'black' }, 'theme.dark', 'validation/invalid-type'],
      [{ background: '#ffffff' }, 'theme', 'validation/unknown-field']
    ].each do |value, path, code|
      bad = assert_raises(CalmLens::APIError) { mock.projects.update_platform_settings(theme: value) }
      assert_includes bad.details['issues'].map { |issue| issue.values_at('path', 'code') }, [path, code], value.inspect
    end
    assert_equal '#A1B2C3', mock.projects.get_platform_settings.theme.dark.primary
  end

  def test_discussion_imports_validate_attachments
    mock = CalmLens::MockServerClient.new
    mock.projects.get_platform_settings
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
