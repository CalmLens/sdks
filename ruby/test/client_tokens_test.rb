# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

class ClientTokensTest < Minitest::Test
  API_KEY = 'clsk_use_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHabcdef'
  AUTHOR = { id: 'user-1', name: 'Priya' }.freeze

  def client(api_key = API_KEY)
    CalmLens::ServerClient.new(api_key: api_key, project_id: 'project', transport: ->(_) { flunk 'sent a request' })
  end

  def sign(author: AUTHOR, **)
    CalmLens::MockServerClient.sign_client_token(API_KEY, { project_id: 'project-1', author: author, ** }, now: 0)
  end

  def decode(token)
    assert token.start_with?('clct_')
    body, signature = token.delete_prefix('clct_').split('.')
    [JSON.parse(body.tr('-_', '+/').unpack1('m')), body, signature]
  end

  def signature(body, api_key)
    OpenSSL::HMAC.hexdigest('SHA256', Digest::SHA256.hexdigest(api_key), "calmlens-client-token:v1:#{body}")
  end

  def test_the_mock_signs_tokens_with_its_key_without_a_request
    key = CalmLens::MockServerClient.create_api_key
    mock = CalmLens::MockServerClient.new(api_key: key)
    _, body, sent = decode(mock.client_tokens.sign(upload: { uploader_id: 'upl-1' })['token'])
    assert_equal signature(body, key), sent
    assert_empty mock.requests
  end

  def test_the_mock_uses_its_clock_when_signing_client_tokens
    now = 1_760_000_000_000
    mock = CalmLens::MockServerClient.new(now: -> { now })
    first = mock.client_tokens.sign(author: AUTHOR, expires_in: 60)
    assert_equal now + 60_000, first.expires_at
    now += 15_000
    second = mock.client_tokens.sign(author: AUTHOR, expires_in: 60)
    assert_equal now + 60_000, second.expires_at
  end

  def test_a_lifetime_over_an_hour_is_refused
    assert_equal 3_600_000, sign(expires_in: 3600).expires_at
    [3601, 7200].each do |ttl|
      [-> { client.client_tokens.sign(author: AUTHOR, expires_in: ttl) },
       -> { sign(expires_in: ttl) }].each do |signing|
        assert_equal 'sdk/invalid-argument', assert_raises(CalmLens::Error) { signing.call }.code, ttl
      end
    end
  end

  def test_an_email_must_be_an_email_address
    ['priya', 'priya@', '@example.com', 'pri ya@example.com', 'a@b@c', "#{'a' * 310}@example.com"].each do |email|
      assert_equal 'sdk/invalid-argument', assert_raises(CalmLens::Error) { sign(author: AUTHOR.merge(email: email)) }.code, email
    end
    assert_equal 600_000, sign(author: AUTHOR.merge(email: 'priya@example.com')).expires_at
  end
end
