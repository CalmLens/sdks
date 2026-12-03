# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'

# API-key uploads through a preset on the paths the shared scenarios don't reach: parts and URLs.
class MockUploadPresetTest < Minitest::Test
  def test_a_first_part_keeps_to_its_upload_preset_and_takes_its_visibility
    mock = CalmLens::MockServerClient.new(part_size_bytes: 5 * 1024 * 1024)
    presets = mock.upload_presets.ensure(upload_presets: [{ key: 'open', name: 'Open', visibility: 'public' },
                                                          { key: 'small', name: 'Small', max_size_in_bytes: 5_500_000 }])['uploadPresets']
    size = 6 * 1024 * 1024
    [{ data: 'x'.b * size, type: 'video/mp4' }, { plain_text: 'x' * size, type: 'text/plain' }].each do |content|
      asset = mock.assets.create(name: 'big', content: content, upload_preset_id: presets[0]['id'])
      assert_equal ['public', presets[0]['id']], asset.to_h.values_at('visibility', 'uploadPresetId')
      error = assert_raises(CalmLens::Error) { mock.assets.create(name: 'big', content: content, upload_preset_id: presets[1]['id']) }
      assert_equal ['upload/too-large', { 'limitBytes' => 5_500_000, 'source' => 'preset' }], [error.code, error.details]
    end
  end

  def test_a_url_upload_takes_its_upload_preset_and_an_unknown_one_is_refused
    mock = CalmLens::MockServerClient.new
    preset = mock.upload_presets.ensure(upload_presets: [{ key: 'open', name: 'Open', visibility: 'public' }])['uploadPresets'][0]
    asset = mock.assets.create(name: 'site', url: 'https://example.com/page', upload_preset_id: preset['id'])
    assert_equal 'public', asset['visibility']
    error = assert_raises(CalmLens::NotFoundError) { mock.assets.create(name: 'site', url: 'https://example.com/page', upload_preset_id: 'preset_missing') }
    assert_equal 'upload-preset/not-found', error.code
  end

  def test_a_browser_upload_through_a_token_preset_arrives_once_per_token
    key = CalmLens::MockServerClient.create_api_key
    mock = CalmLens::MockServerClient.new(api_key: key)
    preset = mock.upload_presets.ensure(upload_presets: [{ key: 'avatars', name: 'Avatars', visibility: 'public',
                                                           access: 'token' }])['uploadPresets'][0]
    png = "\x89PNG".b
    error = assert_raises(CalmLens::APIError) { mock.receive_preset_upload(preset['id'], png, name: 'a.png', content_type: 'image/png') }
    assert_equal CalmLens::ErrorCodes::UPLOAD_PRESET_TOKEN_REQUIRED, error.code
    token = mock.upload_tokens.sign(upload_preset_id: preset['id'], external_id: 'user-7')['token']
    asset = mock.receive_preset_upload(preset['id'], png, name: 'a.png', content_type: 'image/png', upload_token: token)
    stored = mock.assets.retrieve_by_external_id('user-7')
    assert_equal [asset['id'], preset['id'], 'public', 'image'], stored.to_h.values_at('id', 'uploadPresetId', 'visibility', 'type')
    error = assert_raises(CalmLens::APIError) do
      mock.receive_preset_upload(preset['id'], png, name: 'b.png', content_type: 'image/png', upload_token: token)
    end
    assert_equal CalmLens::ErrorCodes::UPLOAD_TOKEN_USED, error.code
    foreign = CalmLens::MockServerClient.new(api_key: CalmLens::MockServerClient.create_api_key([{ actions: ['assets:read'] }]))
                                        .upload_tokens.sign(upload_preset_id: preset['id'])['token']
    error = assert_raises(CalmLens::APIError) { mock.receive_preset_upload(preset['id'], 'hello', name: 'c.txt', upload_token: foreign) }
    assert_equal CalmLens::ErrorCodes::UPLOAD_TOKEN_INVALID, error.code
  end

  def test_a_browser_upload_follows_the_presets_rules
    mock = CalmLens::MockServerClient.new
    definition = { key: 'notes', name: 'Notes', access: 'anyone', daily_upload_limit: 10, max_size_in_bytes: 4,
                   allowed_content_types: ['text/plain'] }
    preset = mock.upload_presets.ensure(upload_presets: [definition])['uploadPresets'][0]
    error = assert_raises(CalmLens::APIError) { mock.receive_preset_upload(preset['id'], 'too long', name: 'a.txt') }
    assert_equal [CalmLens::ErrorCodes::UPLOAD_TOO_LARGE, 'preset'], [error.code, error.details['source']]
    error = assert_raises(CalmLens::APIError) do
      mock.receive_preset_upload(preset['id'], "\x89PNG".b, name: 'a.png', content_type: 'image/png')
    end
    assert_equal CalmLens::ErrorCodes::UNSUPPORTED_UPLOAD_TYPE, error.code
    queued = mock.receive_preset_upload(preset['id'], 'hi', name: 'a.txt', wait: false)
    assert_equal ['plaintext-document', preset['id']], queued.to_h.values_at('type', 'uploadPresetId')
    uploaded = mock.events.list(since: 0)['items'].select { |event| event['type'] == 'asset.uploaded' }
    assert_equal([queued['id']], uploaded.map { |event| event['resource']['id'] })
  end
end
