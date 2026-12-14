# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'
require_relative 'contract_fixtures'

# Replays testdata/signed-asset-urls.json: signed asset URLs are signed locally with the API key,
# byte for byte as CalmLens checks them, and invalid options are refused before signing.
class ContractSignedAssetUrlsTest < Minitest::Test
  extend ContractFixtures

  FIXTURE = fixture('signed-asset-urls')
  FIRST = FIXTURE['signing'][0]

  def sign(item)
    options = item['options'].to_h { |key, value| [key.gsub(/([A-Z])/) { "_#{Regexp.last_match(1).downcase}" }.to_sym, value] }
    CalmLens::MockServerClient.sign_asset_url(item.fetch('apiKey', FIRST['apiKey']), options,
                                              project_id: item.fetch('clientProjectId', FIRST['clientProjectId']),
                                              now: item.fetch('now', FIRST['now']),
                                              cdn_base_url: item.fetch('cdnBaseUrl', FIRST['cdnBaseUrl']))
  end

  FIXTURE['signing'].each_with_index do |item, index|
    define_method("test_signing_#{index + 1}_#{item['name'].downcase.gsub(/[^a-z0-9]+/, '_')}") do
      expected = item['expected']
      assert_equal({ 'url' => expected['url'], 'expiresAt' => expected['expiresAt'] }, sign(item).to_h)
      options = item['options']
      sym_options = options.to_h { |key, value| [key.gsub(/([A-Z])/) { "_#{Regexp.last_match(1).downcase}" }.to_sym, value] }
      sym_options.delete(:expires_in)
      client = CalmLens::ServerClient.new(api_key: item['apiKey'], project_id: item['clientProjectId'], cdn_base_url: item['cdnBaseUrl'])
      has_transform = !options['transform'].nil? && options['transform'] != ''
      selector = if has_transform
                   client.cdn.get_asset_url(**sym_options).split('?', 2).first.split('/assets/', 2).last.split('/', -1).drop(3).join('/')
                 else
                   ''
                 end
      asset = options.slice('assetId', 'externalId')
      scope = CalmLens::CDN::AssetGrant.scope(options.fetch('resource', 'rendered'), options['lens'], selector,
                                              has_transform: has_transform)
      assert_equal expected['payload'].split('.')[3], scope
      assert_equal expected['token'], CalmLens::CDN::AssetGrant.sign(item['apiKey'], options.fetch('projectId', item['clientProjectId']),
                                                                     asset, scope, expected['expiresAt'])
    end
  end

  FIXTURE['transformSigning'].each_with_index do |item, index|
    define_method("test_transform_signing_#{index + 1}_#{item['name'].downcase.gsub(/[^a-z0-9]+/, '_')}") do
      options = item['options'].to_h { |key, value| [key.gsub(/([A-Z])/) { "_#{Regexp.last_match(1).downcase}" }.to_sym, value] }
      client = CalmLens::ServerClient.new(api_key: item['apiKey'], project_id: item['clientProjectId'], cdn_base_url: item['cdnBaseUrl'])
      assert_equal item['expected']['url'], client.cdn.sign_transform_url(**options)
    end
  end

  FIXTURE['rejections'].each_with_index do |item, index|
    define_method("test_rejection_#{index + 1}_#{item['name'].downcase.gsub(/[^a-z0-9]+/, '_')}") do
      error = assert_raises(CalmLens::Error) { sign(item) }
      assert_equal item['error'], error.code
    end
  end

  def test_defaults_match_the_fixture
    assert_equal [FIXTURE['defaultExpiresInSeconds'], FIXTURE['maxExpiresInSeconds']],
                 [CalmLens::CDN::DEFAULT_SIGNED_URL_EXPIRES_IN, CalmLens::CDN::MAX_SIGNED_URL_EXPIRES_IN]
  end
end
