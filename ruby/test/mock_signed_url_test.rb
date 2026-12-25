# frozen_string_literal: true

require 'json'
require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'

# Signed asset URLs: each is signed for a resource and ends in it.
class MockSignedUrlTest < Minitest::Test
  SHARE = CalmLens::MockServerClient.create_api_key([{ actions: %w[assets:share] }])

  def test_asset_info_moderation_pending_is_false_when_an_older_response_lacks_it
    older = { 'id' => 'a', 'projectId' => 'project', 'type' => 'image', 'content' => {}, 'availability' => 'unavailable' }
    assert_equal false, CalmLens::AssetInfo.new(older).moderation_pending
    assert_equal true, CalmLens::AssetInfo.new(older.merge('moderationPending' => true)).moderation_pending
  end

  def test_only_a_url_signed_for_the_original_serves_it
    mock = CalmLens::MockServerClient.new(api_key: SHARE)
    asset = mock.assets.classify(name: 'photo.png', content: { data: 'hello', type: 'image/png' },
                                 processing_options: { retain_content: true })
    original = mock.cdn.sign_asset_url(asset_id: asset['id'], resource: 'original')['url']
    assert_match %r{/original\z}, original
    assert_equal [200, 'hello'], [mock.fetch_cdn(original).status, mock.fetch_cdn(original).body]
    rendered = mock.cdn.sign_asset_url(asset_id: asset['id'], resource: 'rendered')['url']
    refused = mock.fetch_cdn("#{rendered.delete_suffix('/rendered')}/original")
    assert_equal [403, 'signed-url/not-granted'], [refused.status, JSON.parse(refused.body)['code']]
    # A URL ending in a resource reads the same info as its asset URL.
    assert_equal asset['id'], mock.cdn.get_asset_info(original)['id']
    assert_raises(CalmLens::InvalidArgumentError) { mock.cdn.sign_asset_url(asset_id: asset['id'], original: true) }
  end

  def test_the_url_is_signed_with_the_key_without_a_request_and_names_the_asset_by_external_id
    mock = CalmLens::MockServerClient.new(api_key: SHARE)
    asset = mock.assets.classify(name: 'photo.png', external_id: 'photo-1', content: { data: 'hello', type: 'image/png' },
                                 processing_options: { retain_content: true })
    sent = mock.requests.size
    url = mock.cdn.sign_asset_url(external_id: 'photo-1')['url']
    assert_equal sent, mock.requests.size
    assert_equal [200, asset['id']], [mock.fetch_cdn(url).status, mock.cdn.get_asset_info(url)['id']]
  end

  def test_the_cdn_refuses_a_grant_another_key_signed_a_changed_one_and_one_outliving_a_day
    now = 1_760_000_000_000
    key = SHARE
    mock = CalmLens::MockServerClient.new(api_key: key, now: -> { now })
    asset = mock.assets.classify(name: 'photo.png', content: { data: 'hello', type: 'image/png' },
                                 processing_options: { retain_content: true })
    other = CalmLens::MockServerClient.new(api_key: CalmLens::MockServerClient.create_api_key([{ actions: ['assets:read'] }]))
    foreign = other.cdn.sign_asset_url(asset_id: asset['id'])['url']
    url = mock.cdn.sign_asset_url(asset_id: asset['id'])['url']
    token = url[%r{/(sig_[\w-]+)/}, 1]
    tampered = url.sub(token, "#{token[0..-2]}#{token[-1] == 'A' ? 'B' : 'A'}")
    long = CalmLens::CDN::AssetGrant.sign(key, 'project-1', { 'assetId' => asset['id'] }, '',
                                          now + (CalmLens::CDN::MAX_SIGNED_URL_EXPIRES_IN * 1000) + 61_000)
    [foreign, tampered, url.sub(token, long)].each do |refused|
      response = mock.fetch_cdn(refused)
      assert_equal [403, 'signed-url/invalid'], [response.status, JSON.parse(response.body)['code']]
    end
  end

  def test_a_signed_transform_url_locks_transform_options_while_allowing_format_dpr_and_info
    mock = CalmLens::MockServerClient.new(api_key: SHARE)
    asset = mock.assets.classify(name: 'photo.png', content: { data: 'hello', type: 'image/png' },
                                 processing_options: { retain_content: true })
    url = mock.cdn.sign_asset_url(
      asset_id: asset['id'],
      transform: 'width=640,overlays.0.text=Sample,format=avif'
    )['url']
    base = url.split('/rendered/', 2).first
    assert_equal [200, 'hello'], [mock.fetch_cdn(url).status, mock.fetch_cdn(url).body]
    varied = mock.fetch_cdn(url.sub('format=avif', 'format=webp,dpr=2'))
    assert_equal [200, 'hello'], [varied.status, varied.body]
    assert_equal 200, mock.fetch_cdn("#{base}/info").status
    [
      "#{base}/rendered/width=640",
      "#{base}/rendered",
      "#{base}/rendered/@sm",
      "#{base}/original",
      "#{base}/preview/width=640,overlays.0.text=Sample,format=avif"
    ].each do |blocked|
      response = mock.fetch_cdn(blocked)
      assert_equal [403, 'signed-url/not-granted'], [response.status, JSON.parse(response.body)['code']]
    end
  end
end
