# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens/testing'

class CommenterTokensTest < Minitest::Test
  API_KEY = 'clsk_use_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHabcdef'
  USER = { id: 'user-1', name: 'Priya' }.freeze

  def client
    CalmLens::ServerClient.new(api_key: API_KEY, project_id: 'project', transport: ->(_) { flunk 'sent a request' })
  end

  def sign(user: USER, **)
    CalmLens::MockServerClient.sign_commenter_token(API_KEY, { site_id: 'site-1', user: user, ** }, now: 0)
  end

  def test_a_lifetime_over_an_hour_is_refused
    assert_equal 3_600_000, sign(expires_in_seconds: 3600).expires_at
    [3601, 7200].each do |ttl|
      [-> { client.commenter_tokens.sign(site_id: 'site-1', user: USER, expires_in_seconds: ttl) },
       -> { sign(expires_in_seconds: ttl) }].each do |signing|
        assert_equal 'sdk/invalid-argument', assert_raises(CalmLens::Error) { signing.call }.code, ttl
      end
    end
  end

  def test_an_email_must_be_an_email_address
    ['priya', 'priya@', '@example.com', 'pri ya@example.com', 'a@b@c', "#{'a' * 310}@example.com"].each do |email|
      assert_equal 'sdk/invalid-argument', assert_raises(CalmLens::Error) { sign(user: USER.merge(email: email)) }.code, email
    end
    assert_equal 600_000, sign(user: USER.merge(email: 'priya@example.com')).expires_at
  end
end
