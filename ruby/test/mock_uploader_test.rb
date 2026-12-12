# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'

# Uploads through an uploader on the paths the shared scenarios don't reach: parts, URLs, browser
# uploads and the site an uploader belongs to.
class MockUploaderTest < Minitest::Test
  def test_a_first_part_keeps_to_its_uploader_and_takes_its_visibility
    mock = CalmLens::MockServerClient.new(part_size_bytes: 5 * 1024 * 1024)
    site = mock.sites.create(name: 'Site', origins: [])['id']
    uploaders = mock.uploaders.ensure(uploaders: [{ key: 'open', site_id: site, name: 'Open', visibility: 'public' },
                                                  { key: 'small', site_id: site, name: 'Small',
                                                    max_size_in_bytes: 5_500_000 }])['uploaders']
    size = 6 * 1024 * 1024
    [{ data: 'x'.b * size, type: 'video/mp4' }, { plain_text: 'x' * size, type: 'text/plain' }].each do |content|
      asset = mock.assets.create(name: 'big', content: content, uploader_id: uploaders[0]['id'])
      assert_equal ['public', uploaders[0]['id']], asset.to_h.values_at('visibility', 'uploaderId')
      error = assert_raises(CalmLens::Error) { mock.assets.create(name: 'big', content: content, uploader_id: uploaders[1]['id']) }
      assert_equal ['upload/too-large', { 'limitBytes' => 5_500_000, 'source' => 'uploader' }], [error.code, error.details]
    end
  end

  def test_a_url_upload_takes_its_uploader_and_an_unknown_one_is_refused
    mock = CalmLens::MockServerClient.new
    site = mock.sites.create(name: 'Site', origins: [])['id']
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'open', site_id: site, name: 'Open', visibility: 'public' }])['uploaders'][0]
    asset = mock.assets.create(name: 'site', url: 'https://example.com/page', uploader_id: uploader['id'])
    assert_equal 'public', asset['visibility']
    error = assert_raises(CalmLens::NotFoundError) { mock.assets.create(name: 'site', url: 'https://example.com/page', uploader_id: 'upl_missing') }
    assert_equal 'uploader/not-found', error.code
  end

  def test_a_browser_upload_through_a_token_uploader_arrives_once_per_token
    key = CalmLens::MockServerClient.create_api_key
    mock = CalmLens::MockServerClient.new(api_key: key)
    site = mock.sites.create(name: 'Site', origins: [])['id']
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'avatars', site_id: site, name: 'Avatars', visibility: 'public',
                                                   access: 'token' }])['uploaders'][0]
    png = "\x89PNG".b
    error = assert_raises(CalmLens::APIError) { mock.receive_uploader_upload(uploader['id'], png, name: 'a.png', content_type: 'image/png') }
    assert_equal CalmLens::ErrorCodes::UPLOADER_TOKEN_REQUIRED, error.code
    token = mock.upload_tokens.sign(uploader_id: uploader['id'], external_id: 'user-7', author_id: 'author-7')['token']
    asset = mock.receive_uploader_upload(uploader['id'], png, name: 'a.png', content_type: 'image/png', upload_token: token)
    stored = mock.assets.retrieve_by_external_id('user-7')
    assert_equal [asset['id'], uploader['id'], 'public', 'image', 'author-7'],
                 stored.to_h.values_at('id', 'uploaderId', 'visibility', 'type', 'authorId')
    error = assert_raises(CalmLens::APIError) do
      mock.receive_uploader_upload(uploader['id'], png, name: 'b.png', content_type: 'image/png', upload_token: token)
    end
    assert_equal CalmLens::ErrorCodes::UPLOAD_TOKEN_USED, error.code
    foreign = CalmLens::MockServerClient.new(api_key: CalmLens::MockServerClient.create_api_key([{ actions: ['assets:read'] }]))
                                        .upload_tokens.sign(uploader_id: uploader['id'])['token']
    error = assert_raises(CalmLens::APIError) { mock.receive_uploader_upload(uploader['id'], 'hello', name: 'c.txt', upload_token: foreign) }
    assert_equal CalmLens::ErrorCodes::UPLOAD_TOKEN_INVALID, error.code
  end

  def test_a_browser_upload_joins_the_bundle_its_token_names_as_a_queued_part
    key = CalmLens::MockServerClient.create_api_key
    mock = CalmLens::MockServerClient.new(api_key: key)
    site = mock.sites.create(name: 'Site', origins: [])['id']
    folder = mock.folders.create(name: 'Posts')['id']
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'photos', site_id: site, name: 'Photos', visibility: 'public',
                                                   access: 'token' }])['uploaders'][0]
    bundle = mock.assets.create(type: 'bundle', name: 'Post', folder_id: folder, visibility: 'private', author_id: 'user-7')
    token = mock.upload_tokens.sign(uploader_id: uploader['id'], parent_id: bundle.id)['token']
    part = mock.receive_uploader_upload(uploader['id'], "\x89PNG".b, name: 'a.png', content_type: 'image/png', upload_token: token)
    # The part takes the bundle's folder, visibility and author, not the uploader's, and waits for its bundle.
    assert_equal [bundle.id, folder, 'private', 'user-7', 'processing', nil],
                 [part.parent_id, part.folder_id, part.visibility, part.author_id, part.classification.status,
                  part.classification.moderation.decision]
    assert_equal 'completed', mock.assets.complete_bundle(bundle.id).bundle.status
    late = mock.upload_tokens.sign(uploader_id: uploader['id'], parent_id: bundle.id)['token']
    error = assert_raises(CalmLens::APIError) do
      mock.receive_uploader_upload(uploader['id'], "\x89PNG".b, name: 'b.png', content_type: 'image/png', upload_token: late)
    end
    assert_equal [CalmLens::ErrorCodes::BUNDLE_CLOSED, { 'status' => 'completed' }], [error.code, error.details]
    # A part has no external ID of its own, so a token naming one is refused for a bundle.
    open = mock.assets.create(type: 'bundle', name: 'Open')
    named = mock.upload_tokens.sign(uploader_id: uploader['id'], parent_id: open.id, external_id: 'x')['token']
    error = assert_raises(CalmLens::APIError) do
      mock.receive_uploader_upload(uploader['id'], "\x89PNG".b, name: 'c.png', content_type: 'image/png', upload_token: named)
    end
    assert_equal [CalmLens::ErrorCodes::BUNDLE_PART_FIELD_NOT_ALLOWED, { 'field' => 'externalId' }], [error.code, error.details]
  end

  def test_a_sites_lists_hold_only_its_uploaders_assets_and_authors
    mock = CalmLens::MockServerClient.new
    mine, other = %w[Mine Other].map { |name| mock.sites.create(name: name, origins: [])['id'] }
    folder = mock.folders.create(name: 'Visitors')['id']
    mock.sites.update(mine, default_folder_id: folder)
    ours, theirs = mock.uploaders.ensure(uploaders: [{ key: 'ours', site_id: mine, name: 'Ours' },
                                                     { key: 'theirs', site_id: other, name: 'Theirs' }])['uploaders']
    text = { plain_text: 'hi', type: 'text/plain' }
    through = mock.assets.classify(name: 'a', content: text, uploader_id: ours['id'], author_id: 'ada')
    named = mock.assets.classify(name: 'b', content: text, site_id: mine, author_id: 'ada')
    mock.assets.classify(name: 'c', content: text, uploader_id: theirs['id'], author_id: 'bob')
    # An upload through an uploader takes its site, and the site's folder when the uploader has none.
    assert_equal [mine, folder, mine, nil], [through['siteId'], through['folderId'], named['siteId'], named['folderId']]
    assert_equal [named['id'], through['id']].sort, mock.sites.list_assets(mine).auto_paging_each.map { |item| item['id'] }.sort
    assert_equal([through['id']], mock.assets.list(site_id: mine, uploader_id: ours['id'])['items'].map { |item| item['id'] })
    assert_equal([ours['id']], mock.sites.list_uploaders(mine)['items'].map { |item| item['id'] })
    assert_equal([theirs['id']], mock.uploaders.list(site_id: other)['items'].map { |item| item['id'] })
    authors = mock.sites.list_authors(mine)['items'].map { |author| author.to_h.values_at('authorId', 'site') }
    site = { 'siteId' => mine, 'strikes' => 0, 'firstSeenAt' => through['createdAt'], 'lastSeenAt' => named['createdAt'] }
    assert_equal [['ada', site]], authors
    refute mock.authors.list['items'].first.to_h.key?('site')
    error = assert_raises(CalmLens::APIError) { mock.assets.create(name: 'd', content: text, uploader_id: ours['id'], site_id: other) }
    assert_equal [CalmLens::ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, { 'field' => 'siteId' }], [error.code, error.details]
    error = assert_raises(CalmLens::APIError) { mock.uploaders.ensure(uploaders: [{ key: 'x', site_id: 'site_missing', name: 'X' }]) }
    assert_equal CalmLens::ErrorCodes::UPLOADER_INVALID_SITE, error.code
    error = assert_raises(CalmLens::NotFoundError) { mock.sites.list_assets('site_missing') }
    assert_equal CalmLens::ErrorCodes::SITE_NOT_FOUND, error.code
  end

  def test_a_browser_upload_follows_the_uploaders_rules
    mock = CalmLens::MockServerClient.new
    site = mock.sites.create(name: 'Site', origins: [])['id']
    definition = { key: 'notes', site_id: site, name: 'Notes', access: 'anyone', daily_upload_limit: 10, max_size_in_bytes: 4,
                   allowed_content_types: ['text/plain'] }
    uploader = mock.uploaders.ensure(uploaders: [definition])['uploaders'][0]
    error = assert_raises(CalmLens::APIError) { mock.receive_uploader_upload(uploader['id'], 'too long', name: 'a.txt') }
    assert_equal [CalmLens::ErrorCodes::UPLOAD_TOO_LARGE, 'uploader'], [error.code, error.details['source']]
    error = assert_raises(CalmLens::APIError) do
      mock.receive_uploader_upload(uploader['id'], "\x89PNG".b, name: 'a.png', content_type: 'image/png')
    end
    assert_equal CalmLens::ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, error.code
    queued = mock.receive_uploader_upload(uploader['id'], 'hi', name: 'a.txt', wait: false)
    assert_equal ['plaintext-document', uploader['id']], queued.to_h.values_at('type', 'uploaderId')
    uploaded = mock.events.list(since: 0)['items'].select { |event| event['type'] == 'asset.uploaded' }
    assert_equal([queued['id']], uploaded.map { |event| event['resource']['id'] })
  end
end
