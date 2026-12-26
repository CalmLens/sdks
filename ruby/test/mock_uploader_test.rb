# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'

# Uploads through an uploader on the paths the shared scenarios don't reach: parts, URLs, browser
# uploads and the site an uploader belongs to.
class MockUploaderTest < Minitest::Test
  def test_a_first_part_keeps_to_its_uploader_and_takes_its_visibility
    mock = CalmLens::MockServerClient.new(part_size_bytes: 5 * 1024 * 1024)
    uploaders = mock.uploaders.ensure(uploaders: [{ key: 'open', name: 'Open', visibility: 'public' },
                                                  { key: 'small', name: 'Small',
                                                    max_size_in_bytes: 5_500_000 }])['uploaders']
    size = 6 * 1024 * 1024
    [{ data: 'x'.b * size, type: 'video/mp4' }, { plain_text: 'x' * size, type: 'text/plain' }].each do |content|
      asset = mock.assets.create(name: 'big', content: content, uploader_id: uploaders[0]['id'])
      assert_equal ['public', uploaders[0]['id']], asset.to_h.values_at('visibility', 'uploaderId')
      error = assert_raises(CalmLens::Error) { mock.assets.create(name: 'big', content: content, uploader_id: uploaders[1]['id']) }
      assert_equal ['upload/too-large', { 'limitBytes' => 5_500_000, 'source' => 'uploader' }], [error.code, error.details]
    end
  end

  def test_settings_by_type_are_stored_without_empty_ones
    mock = CalmLens::MockServerClient.new
    by_type = { image: { max_size_in_bytes: 4 }, audio: { max_size_in_bytes: 8 }, video: {} }
    created = mock.uploaders.create(key: 'media', name: 'Media', by_type: by_type)
    assert_equal({ 'image' => { 'maxSizeInBytes' => 4 }, 'audio' => { 'maxSizeInBytes' => 8 } }, created.to_h['byType'])
    assert_equal 4, created.by_type['image'].max_size_in_bytes
    # The same settings in another order are no change.
    assert_equal 1, mock.uploaders.update(created.id, by_type: by_type.to_a.reverse.to_h).revision
    assert_equal created.by_type, mock.uploaders.update(created.id, name: 'Files').by_type
    assert_nil mock.uploaders.update(created.id, by_type: {}).by_type
    [[{ website: {} }, 'invalid-value'], [{ '.pdf' => { max_size: 4 } }, 'unknown-field']].each do |refused, code|
      error = assert_raises(CalmLens::APIError) { mock.uploaders.update(created.id, by_type: refused) }
      assert_equal "validation/#{code}", error.details['issues'][0]['code']
    end
    # JSON is held to the plain text limit, and an Office file to the document one.
    mock.uploaders.update(created.id, by_type: { 'plaintext-document': { max_size_in_bytes: 4 },
                                                 'multimedia-document': { max_size_in_bytes: 6 } })
    { 'application/json' => 4, 'application/msword' => 6 }.each do |type, limit|
      error = assert_raises(CalmLens::Error) do
        mock.assets.create(name: 'file', content: { data: '12345678'.b, type: type }, uploader_id: created.id)
      end
      assert_equal ['upload/too-large', { 'limitBytes' => limit, 'source' => 'uploader' }], [error.code, error.details]
    end
  end

  def test_an_uploader_takes_file_types_and_the_closest_ones_limit
    mock = CalmLens::MockServerClient.new
    uploader = mock.uploaders.create(key: 'files', name: 'Files', allowed_content_types: ['image', '.PDF'],
                                     by_type: { 'multimedia-document' => { max_size_in_bytes: 4 }, '.pdf' => { max_size_in_bytes: 8 } })
    # The name says nothing of the type: the content type decides.
    upload = lambda do |type, data|
      mock.assets.create(name: 'file.pdf', content: { data: data.b, type: type }, uploader_id: uploader.id)
    end
    pdf = upload.call('application/pdf', '12345678')
    image = upload.call('image/png', '123456789')
    docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    error = assert_raises(CalmLens::Error) { upload.call(docx, '1234') }
    assert_equal ['upload/unsupported-type', 'uploader'], [error.code, error.details['source']]
    error = assert_raises(CalmLens::Error) { upload.call('application/pdf', '123456789') }
    assert_equal ['upload/too-large', 8], [error.code, error.details['limitBytes']]
    { '.pdf' => [pdf], 'image,application/pdf' => [pdf, image], 'video' => [] }.each do |accept, listed|
      assert_equal listed.map(&:id).sort, mock.assets.list(accept: accept).map(&:id).sort, accept
      assert_equal listed.map(&:id).sort, mock.assets.search(query: 'file', accept: accept).items.map { |item| item.asset.id }.sort, accept
    end
    assert mock.client_tokens.sign(read: { accept: 'image,video/mp4,.pdf' }).token
    ['images', Array.new(21) { |index| "image/x#{index}" }.join(',')].each do |accept|
      assert_raises(CalmLens::Error) { mock.client_tokens.sign(read: { accept: accept }) }
    end
  end

  def test_a_url_upload_takes_its_uploader_and_an_unknown_one_is_refused
    mock = CalmLens::MockServerClient.new
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'open', name: 'Open', visibility: 'public' }])['uploaders'][0]
    asset = mock.assets.create(name: 'site', url: 'https://example.com/page', uploader_id: uploader['id'])
    assert_equal 'public', asset['visibility']
    error = assert_raises(CalmLens::NotFoundError) { mock.assets.create(name: 'site', url: 'https://example.com/page', uploader_id: 'upl_missing') }
    assert_equal 'uploader/not-found', error.code
  end

  def test_a_browser_upload_through_a_token_uploader_arrives_once_per_token
    key = CalmLens::MockServerClient.create_api_key
    mock = CalmLens::MockServerClient.new(api_key: key)
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'avatars', name: 'Avatars', visibility: 'public',
                                                   access: 'token' }])['uploaders'][0]
    png = "\x89PNG".b
    error = assert_raises(CalmLens::APIError) { mock.receive_uploader_upload(uploader['id'], png, name: 'a.png', content_type: 'image/png') }
    assert_equal ['client-token/required', 401], [error.code, error.status]
    token = mock.client_tokens.sign(upload: { uploader_id: uploader['id'], external_id: 'user-7' }, author: { id: 'author-7' })['token']
    asset = mock.receive_uploader_upload(uploader['id'], png, name: 'a.png', content_type: 'image/png', client_token: token)
    stored = mock.assets.retrieve_by_external_id('user-7')
    assert_equal [asset['id'], uploader['id'], 'public', 'image', 'author-7'],
                 stored.to_h.values_at('id', 'uploaderId', 'visibility', 'type', 'authorId')
    error = assert_raises(CalmLens::APIError) do
      mock.receive_uploader_upload(uploader['id'], png, name: 'b.png', content_type: 'image/png', client_token: token)
    end
    assert_equal ['client-token/used', 409], [error.code, error.status]
    reusable = mock.client_tokens.sign(upload: { uploader_id: uploader['id'], single_use: false })['token']
    mock.receive_uploader_upload(uploader['id'], 'one', name: '1.txt', client_token: reusable)
    mock.receive_uploader_upload(uploader['id'], 'two', name: '2.txt', client_token: reusable)
    foreign = CalmLens::MockServerClient.new(api_key: CalmLens::MockServerClient.create_api_key([{ actions: ['assets:read'] }]))
                                        .client_tokens.sign(upload: { uploader_id: uploader['id'] })['token']
    error = assert_raises(CalmLens::APIError) { mock.receive_uploader_upload(uploader['id'], 'hello', name: 'c.txt', client_token: foreign) }
    assert_equal ['client-token/invalid', 401], [error.code, error.status]
    other_project = CalmLens::MockServerClient.new(api_key: key, project_id: 'other-proj')
                                              .client_tokens.sign(upload: { uploader_id: uploader['id'] })['token']
    error = assert_raises(CalmLens::APIError) { mock.receive_uploader_upload(uploader['id'], 'hello', name: 'd.txt', client_token: other_project) }
    assert_equal ['client-token/invalid', 401], [error.code, error.status]
  end

  def test_an_upload_names_its_folder_by_path
    mock = CalmLens::MockServerClient.new(api_key: CalmLens::MockServerClient.create_api_key)
    upload = { name: 'a.png', content: { data: "\x89PNG".b, type: 'image/png' } }
    made = mock.assets.create(**upload, folder: { path: ' users / 123 ', create_if_missing: true })
    assert_equal '123', mock.folders.retrieve(made.folder_id).name
    # Text, a bundle and the first part of an upload find the same folder.
    folder = { path: 'users/123' }
    bundle = mock.assets.create(type: 'bundle', name: 'Post', folder: folder)
    part = mock.assets.create(name: 'a.png', part: { **upload[:content], is_final: true }, folder: folder)
    assert_equal [made.folder_id] * 3, [mock.text.classify(text: 'hi', folder: folder), bundle, part].map(&:folder_id)
    whole = mock.assets.create_bundle(name: 'Post', folder: { path: 'posts', create_if_missing: true }, sub_assets: [upload])
    assert_equal 'posts', mock.folders.retrieve(whole.folder_id).name
    uploader = mock.uploaders.create(key: 'avatars', name: 'Avatars', folder_id: made.folder_id)
    [[{ parent_id: bundle.id }, CalmLens::ErrorCodes::BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, 'folder'],
     [{ uploader_id: uploader.id }, CalmLens::ErrorCodes::UPLOADER_FIELD_NOT_ALLOWED, 'folder'],
     [{ folder: { path: '', create_if_missing: true } }, CalmLens::ErrorCodes::VALIDATION_INVALID_REQUEST, nil],
     [{ folder: { path: (['a'] * 11).join('/'), create_if_missing: true } },
      CalmLens::ErrorCodes::VALIDATION_INVALID_REQUEST, nil]].each do |options, code, field|
      error = assert_raises(CalmLens::APIError) { mock.assets.create(**upload, folder: folder, **options) }
      assert_equal [code, field], [error.code, error.details['field']]
    end
  end

  def test_an_upload_can_return_the_asset_its_external_id_already_has
    mock = CalmLens::MockServerClient.new
    upload = { name: 'a.png', content: { data: "\x89PNG".b, type: 'image/png' }, return_existing: true }
    first = mock.assets.create(**upload, external_id: 'post-1')
    assert_equal 'a.png', mock.assets.classify(**upload, name: 'b.png', external_id: 'post-1').name
    assert_equal first.id, mock.text.classify(text: 'hi', external_id: 'post-1', return_existing: true).id
    assert_equal first.id, mock.assets.create(name: 'c', url: 'https://example.test/c.png', external_id: 'post-1', return_existing: true).id
    assert_equal [first.id], mock.assets.list.map(&:id)
    bundle = mock.assets.create(type: 'bundle', name: 'Post')
    invalid = CalmLens::ErrorCodes::VALIDATION_INVALID_REQUEST
    [[upload, invalid],
     [{ **upload, external_id: 'post-1', overwrite: true }, invalid],
     [{ name: 'a.png', part: { **upload[:content], is_final: true }, external_id: 'post-1', return_existing: true }, invalid],
     [{ type: 'bundle', name: 'Post', external_id: 'post-1', return_existing: true }, invalid],
     [{ **upload, parent_id: bundle.id }, CalmLens::ErrorCodes::BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED]].each do |options, code|
      error = assert_raises(CalmLens::APIError) { mock.assets.create(**options) }
      assert_equal [code, 'returnExisting'], [error.code, error.details['field']]
    end
    error = assert_raises(CalmLens::APIError) { mock.assets.create(**upload, external_id: 'post-1', return_existing: 'yes') }
    assert_equal 'validation/invalid-type', error.details['issues'][0]['code']
  end

  def test_a_move_names_one_folder_by_id_or_path
    mock = CalmLens::MockServerClient.new
    asset = mock.text.classify(text: 'page')
    moved = mock.assets.move(asset.id, folder: { path: 'users/123', create_if_missing: true })
    assert_equal '123', mock.folders.retrieve(moved.folder_id).name
    [{}, { 'folderId' => moved.folder_id, 'folder' => { 'path' => 'users' } }].each do |body|
      error = assert_raises(CalmLens::APIError) { mock.request('POST', "/assets/#{asset.id}/move", body: body) }
      assert_equal [CalmLens::ErrorCodes::VALIDATION_INVALID_REQUEST, { 'field' => 'folderId' }], [error.code, error.details]
    end
    assert_nil mock.assets.move(asset.id, folder_id: nil).folder_id
  end

  def test_a_browser_upload_joins_the_bundle_its_token_names_as_a_queued_sub_asset
    key = CalmLens::MockServerClient.create_api_key
    mock = CalmLens::MockServerClient.new(api_key: key)
    folder = mock.folders.create(name: 'Posts')['id']
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'photos', name: 'Photos', visibility: 'public',
                                                   access: 'token' }])['uploaders'][0]
    bundle = mock.assets.create(type: 'bundle', name: 'Post', folder_id: folder, visibility: 'private', author_id: 'user-7')
    token = mock.client_tokens.sign(upload: { uploader_id: uploader['id'], parent_id: bundle.id })['token']
    sub_asset = mock.receive_uploader_upload(uploader['id'], "\x89PNG".b, name: 'a.png', content_type: 'image/png', client_token: token)
    # The sub-asset takes the bundle's folder, visibility and author, not the uploader's, and waits for its bundle.
    assert_equal [bundle.id, folder, 'private', 'user-7', 'processing', nil],
                 [sub_asset.parent_id, sub_asset.folder_id, sub_asset.visibility, sub_asset.author_id, sub_asset.classification.status,
                  sub_asset.classification.moderation.decision]
    assert_equal 'completed', mock.assets.complete_bundle(bundle.id).bundle.status
    late = mock.client_tokens.sign(upload: { uploader_id: uploader['id'], parent_id: bundle.id })['token']
    error = assert_raises(CalmLens::APIError) do
      mock.receive_uploader_upload(uploader['id'], "\x89PNG".b, name: 'b.png', content_type: 'image/png', client_token: late)
    end
    assert_equal [CalmLens::ErrorCodes::BUNDLE_CLOSED, { 'status' => 'completed' }], [error.code, error.details]
    # A sub-asset has no external ID of its own, so a token naming one is refused for a bundle.
    open = mock.assets.create(type: 'bundle', name: 'Open')
    named = mock.client_tokens.sign(upload: { uploader_id: uploader['id'], parent_id: open.id, external_id: 'x' })['token']
    error = assert_raises(CalmLens::APIError) do
      mock.receive_uploader_upload(uploader['id'], "\x89PNG".b, name: 'c.png', content_type: 'image/png', client_token: named)
    end
    assert_equal [CalmLens::ErrorCodes::BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, { 'field' => 'externalId' }], [error.code, error.details]
  end

  def test_a_browser_upload_follows_the_uploaders_rules
    mock = CalmLens::MockServerClient.new
    definition = { key: 'notes', name: 'Notes', access: 'anyone', daily_upload_limit: 10, max_size_in_bytes: 4,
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
