# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'
require 'net/http'
require 'openssl'
require_relative 'contract_fixtures'
require_relative 'operation_call'

# Replays the shared webhook and client token fixtures (testdata/webhooks.json and
# client-tokens.json, format in packages/sdk-contract/README.md): signing, verification, header
# extraction, parsing, test sends and round trips, and exact and real-clock client tokens.
class ContractWebhooksTest < Minitest::Test
  extend ContractFixtures
  include OperationCall

  # Defines one test per fixture case, named after the case and its position.
  def self.each_case(prefix, cases)
    cases.each_with_index do |item, index|
      label = yield(item).to_s.downcase.gsub(/[^a-z0-9]+/, '_').delete_prefix('_').delete_suffix('_')
      define_method("test_#{prefix}_#{index + 1}_#{label}") { public_send("replay_#{prefix}", item) }
    end
  end

  WEBHOOKS = fixture('webhooks')

  # The future-event fixture: every field, known or not, is kept.
  def replay_webhook_parsing(entry)
    parsed = CalmLens.parse_webhook_event(payload: entry['body'], signature: entry['signature'],
                                          timestamp: entry['timestamp'], secret: entry['secret'], now: entry['now'])
    assert_equal JSON.parse(entry['body']), parsed.to_h
    assert_equal entry['expectedType'], parsed.type
    assert_equal entry['expectedFactKey'], parsed.facts[0]['key']
  end
  each_case('webhook_parsing', WEBHOOKS['parsing']) { |entry| "#{entry['expectedType']} #{entry['expectedFactKey']}" }

  def replay_webhook_signature(vector)
    assert_equal vector['signature'],
                 CalmLens.create_webhook_signature_header(payload: vector['body'], timestamp: vector['timestamp'],
                                                          secret: vector['secret'])
  end
  each_case('webhook_signature', WEBHOOKS['signatures']) { |vector| vector['timestamp'] }

  def replay_webhook_verification(vector)
    valid = CalmLens.verify_webhook_signature(payload: vector['body'], signature: vector['signature'], timestamp: vector['timestamp'],
                                              secret: vector['secret'], now: vector['now'],
                                              tolerance_seconds: vector.fetch('toleranceSeconds', 300))
    assert_equal vector['valid'], valid, vector['name']
  end
  each_case('webhook_verification', WEBHOOKS['verification']) { |vector| vector['name'] }

  def replay_webhook_payload(entry)
    assert_equal entry['payload'], CalmLens.to_webhook_event_payload(entry['event'])
  end
  each_case('webhook_payload', WEBHOOKS['payloads']) { |entry| "#{entry['event']['type']} #{entry['event']['id']}" }

  # The header containers a Ruby receiver gets: a Hash (as Rails and Sinatra give header values),
  # a Rack env and Net::HTTP's headers, which keep repeated values.
  def header_containers(headers)
    net = Net::HTTP::Post.new('/')
    net.initialize_http_header({})
    rack = {}
    headers.each do |name, value|
      Array(value).each { |item| net.add_field(name, item) }
      rack["HTTP_#{name.upcase.tr('-', '_')}"] = Array(value).join(',')
    end
    { 'Hash' => headers, 'Net::HTTPHeader' => net }.merge(headers.values.any?(Array) ? {} : { 'Rack env' => rack })
  end

  def replay_webhook_headers(entry)
    header_containers(entry['headers']).each do |container, headers|
      valid = CalmLens.verify_webhook_request(payload: entry['body'], headers: headers, secret: entry['secret'], now: entry['now'])
      assert_equal entry['valid'], valid, "#{entry['name']} (#{container})"
    end
  end
  each_case('webhook_headers', WEBHOOKS['headerCases']) { |entry| entry['name'] }

  def replay_webhook_parse_error(entry)
    error = assert_raises(CalmLens::WebhookVerificationError) do
      CalmLens.parse_webhook_event(payload: entry['body'], signature: entry['signature'], timestamp: entry['timestamp'],
                                   secret: entry['secret'], now: entry['now'])
    end
    assert_equal entry['error'], error.code
  end
  each_case('webhook_parse_error', WEBHOOKS['parseErrors']) { |entry| entry['name'] }

  def replay_webhook_parsed(entry)
    event = CalmLens.parse_webhook_event(payload: entry['body'], signature: entry['signature'], timestamp: entry['timestamp'],
                                         secret: entry['secret'], now: entry['now'])
    assert_equal entry['expected'], event.to_h
    assert_equal entry['isTest'], event.test?
  end
  each_case('webhook_parsed', WEBHOOKS['parsed']) { |entry| entry['name'] }

  def replay_webhook_test_fact(entry)
    assert_equal entry['isTest'], CalmLens.test_webhook_event?(entry['event']), entry['name']
  end
  each_case('webhook_test_fact', WEBHOOKS['testFacts']) { |entry| entry['name'] }

  def replay_webhook_resource_sequence(entry)
    assert_equal entry['newer'], CalmLens.newer_event?(entry['event'], entry['lastSequence']), entry['name']
    assert_equal entry['newer'], CalmLens::Event.new(entry['event']).newer_than?(entry['lastSequence']), entry['name']
  end
  each_case('webhook_resource_sequence', WEBHOOKS['resourceSequences']) { |entry| entry['name'] }

  # Each lookup reads the event as received (a Hash) and as a parsed delivery's facts.
  def replay_event_fact(entry)
    [entry['event'], CalmLens::Event.new(entry['event'])].each do |event|
      value = CalmLens.get_event_fact(event, entry['key'])
      entry['value'].nil? ? assert_nil(value, entry['name']) : assert_equal(entry['value'], value, entry['name'])
    end
  end
  each_case('event_fact', WEBHOOKS['factLookups']) { |entry| entry['name'] }

  def replay_event_facts(entry)
    [entry['event'], CalmLens::Event.new(entry['event'])].each do |event|
      assert_equal entry['facts'], CalmLens.get_event_facts(event), entry['name']
    end
  end
  each_case('event_facts', WEBHOOKS['factObjects']) { |entry| entry['name'] }

  def replay_webhook_round_trip(entry)
    assert_equal entry['payload'], CalmLens.to_webhook_event_payload(entry['event'])
    assert_equal entry['body'], JSON.generate(entry['payload'])
    headers = CalmLens.create_webhook_headers(payload: entry['body'], delivery_id: entry['deliveryId'], secret: entry['secret'],
                                              timestamp: entry['timestampSeconds'])
    assert_equal entry['headers'], headers
    received = CalmLens.parse_webhook_event(payload: entry['body'], headers: headers, secret: entry['secret'],
                                            now: entry['timestampSeconds'])
    assert_equal entry['payload'], received.to_h
    assert_equal entry['isTest'], received.test?
  end
  each_case('webhook_round_trip', WEBHOOKS['roundTrips']) { |entry| entry['name'] }

  # ---- client-tokens.json ----------------------------------------------------------------------

  CLIENT_TOKENS = fixture('client-tokens')

  def decode_client_token(token)
    return nil unless token.start_with?(CLIENT_TOKENS['prefix'])

    parts = token.delete_prefix(CLIENT_TOKENS['prefix']).split('.', -1)
    return nil unless parts.size == 2

    body, signature = parts
    return nil if body.empty? || !signature.match?(/\A[0-9a-f]{64}\z/)

    json = "#{body.tr('-_', '+/')}#{'=' * (-body.size % 4)}".unpack1('m0').force_encoding(Encoding::UTF_8)
    claims = JSON.parse(json)
    return nil unless claims.is_a?(Hash) && claims['v'] == 1
    return nil unless claims['p'].is_a?(String) && !claims['p'].empty?
    return nil unless claims['k'].is_a?(String) && !claims['k'].empty?
    return nil unless (claims['e'].is_a?(Integer) || claims['e'].is_a?(Float)) && claims['e'].finite?
    return nil if %w[r u a].all? { |key| claims[key].nil? }

    [json, claims, body, signature]
  rescue ArgumentError, JSON::ParserError
    nil
  end

  def replay_client_token_signing(entry)
    assert_client_token_constants
    expected = entry['expected']
    signed = CalmLens::MockServerClient.sign_client_token(
      entry['apiKey'], entry['options'].merge('projectId' => entry['projectId']), now: entry['now'], nonce: entry['nonce']
    )
    assert_equal expected.slice('token', 'expiresAt'), signed.to_h
    json, claims, body, signature = decode_client_token(signed.token)
    assert_equal [expected['bodyJson'], expected['claims'], expected['body'], expected['signature']], [json, claims, body, signature]
    assert_equal OpenSSL::HMAC.hexdigest('SHA256', expected['signingSecret'], CLIENT_TOKENS['signingContext'] + body), signature

    client = CalmLens::ServerClient.new(
      api_key: entry['apiKey'], project_id: entry['projectId'], transport: ->(_) { flunk 'sent a request' }
    )
    before = (Time.now.to_f * 1000).to_i
    signed = call_operation(client, 'clientTokens.sign', entry['options'], nested: :snake)
    after = (Time.now.to_f * 1000).to_i
    lifetime = expected['expiresAt'] - entry['now']
    _, claims, body, signature = decode_client_token(signed.token)
    expected_claims = JSON.parse(JSON.generate(expected['claims'])).merge('e' => signed.expires_at)
    if claims['u'].is_a?(Hash) && claims['u'].key?('n')
      refute_equal entry['nonce'], claims['u']['n']
      expected_claims['u']['n'] = claims['u']['n']
    end
    assert_equal expected_claims, claims
    assert_includes (before + lifetime)..(after + lifetime), signed.expires_at
    assert_equal OpenSSL::HMAC.hexdigest('SHA256', expected['signingSecret'], CLIENT_TOKENS['signingContext'] + body), signature
  end

  def assert_client_token_constants
    assert_equal CalmLens::ClientTokens::TOKEN_PREFIX, CLIENT_TOKENS['prefix']
    assert_equal CalmLens::ClientTokens::SIGNING_CONTEXT, CLIENT_TOKENS['signingContext']
    assert_equal CalmLens::ClientTokens::DEFAULT_TTL_SECONDS, CLIENT_TOKENS['defaultExpiresInSeconds']
    assert_equal CalmLens::ClientTokens::MAX_TTL_SECONDS, CLIENT_TOKENS['maxExpiresInSeconds']
  end
  each_case('client_token_signing', CLIENT_TOKENS['signing']) { |entry| entry['name'] }

  def replay_client_token_rejection(entry)
    client = CalmLens::ServerClient.new(api_key: entry['apiKey'], project_id: entry['options']['projectId'], transport: lambda { |_|
      flunk 'sent a request'
    })
    [-> { call_operation(client, 'clientTokens.sign', entry['options'].except('projectId'), nested: :snake) },
     -> { CalmLens::MockServerClient.sign_client_token(entry['apiKey'], entry['options'], now: 0, nonce: 'n') }].each do |sign|
      assert_equal entry['error'], assert_raises(CalmLens::Error) { sign.call }.code, entry['name']
    end
  end
  each_case('client_token_rejection', CLIENT_TOKENS['rejections']) { |entry| entry['name'] }

  def replay_client_token_verification(entry)
    decoded = decode_client_token(entry['token'])
    verified = false
    if decoded
      _, _, body, signature = decoded
      expected = OpenSSL::HMAC.hexdigest('SHA256', Digest::SHA256.hexdigest(entry['apiKey']), CLIENT_TOKENS['signingContext'] + body)
      verified = OpenSSL.fixed_length_secure_compare(signature, expected)
    end
    assert_equal entry['decodesAndVerifies'], verified, entry['name']
  end
  each_case('client_token_verification', CLIENT_TOKENS['verification']) { |entry| entry['name'] }

  def test_parse_error_names_the_missing_or_invalid_field
    secret = 'secret-key'
    now = 1_700_000_000
    base = { 'id' => 'evt-1', 'projectId' => 'proj-1', 'type' => 'asset.allowed', 'createdAt' => now * 1000 }
    cases = {
      'projectId' => base.except('projectId'),
      'createdAt' => base.merge('createdAt' => 'not-a-number'),
      'severity' => base.merge('severity' => 42),
      'actor.type' => base.merge('actor' => { 'id' => 'u-1' }),
      'actor.id' => base.merge('actor' => { 'type' => 'user', 'id' => 123 }),
      'resource.sequence' => base.merge('resource' => { 'kind' => 'asset', 'id' => 'a-1', 'sequence' => '3' }),
      'facts[0].key' => base.merge('facts' => [{ 'value' => true }]),
      'facts[0].value' => base.merge('facts' => [{ 'key' => 'test' }]),
      'facts[0].url' => base.merge('facts' => [{ 'key' => 'k', 'value' => 1, 'url' => 99 }])
    }
    cases.each do |field, body|
      payload = JSON.generate(body)
      sig = CalmLens.create_webhook_signature_header(payload: payload, timestamp: now, secret: secret)
      error = assert_raises(CalmLens::WebhookVerificationError) do
        CalmLens.parse_webhook_event(payload: payload, signature: sig, timestamp: now, secret: secret, now: now)
      end
      assert_equal CalmLens::SdkErrorCodes::INVALID_WEBHOOK_PAYLOAD, error.code
      assert_includes error.message, field
    end
  end
end
