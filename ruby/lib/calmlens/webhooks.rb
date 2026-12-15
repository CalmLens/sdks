# frozen_string_literal: true

require 'json'
require 'openssl'

# Webhook header names, signature tolerance, event type and verification helpers.
module CalmLens
  # Header carrying the delivery ID. Retries of one delivery repeat it: use it to skip duplicates.
  WEBHOOK_DELIVERY_HEADER = 'x-calmlens-delivery'
  # Header carrying the Unix time (seconds) the delivery was signed.
  WEBHOOK_TIMESTAMP_HEADER = 'x-calmlens-timestamp'
  # Header carrying `v1=<hex HMAC-SHA256>` signatures, comma-separated.
  WEBHOOK_SIGNATURE_HEADER = 'x-calmlens-signature'
  # Deliveries whose timestamp is further than this from the receiver's clock are rejected.
  WEBHOOK_SIGNATURE_TOLERANCE_SECONDS = 300

  # An event from {Events#list} or a verified webhook delivery ({Webhooks.parse_event}). `type` is
  # such as `asset.allowed`; new types may appear, so ignore unknown ones. `resource` is the asset,
  # membership or API key the event is about (`kind`, `id`, `sequence`), or nil for events about no
  # resource; new kinds may appear. Its `sequence` increases with each event about the same resource;
  # deliveries can arrive out of order, see {#newer_than?}. {#to_h} is the body as received.
  class Event
    # @return [Boolean] true for a test send from the portal or CLI.
    def test? = Webhooks.test_event?(self)

    # @param last_sequence [Integer, nil] the highest `resource.sequence` applied for this event's resource
    # @return [Boolean] whether to apply this event after it.
    # @see Webhooks.newer_event?
    def newer_than?(last_sequence) = Webhooks.newer_event?(self, last_sequence)
  end

  # Webhook signing and verification. Always verify the exact bytes received: read the raw body
  # (`request.raw_post` in Rails, `request.body.read` in Rack and Sinatra) before parsing it.
  module Webhooks
    module_function

    # Builds the `x-calmlens-signature` value for a body, for example to test your receiver.
    # @param payload [String] the raw body
    # @param timestamp [String, Integer] Unix seconds
    # @param secret [String]
    # @return [String] `v1=<hex>`
    def signature_header(payload:, timestamp:, secret:)
      raw = raw_body(payload)
      raise Internal.invalid('secret must be a non-empty String') unless secret.is_a?(String) && !secret.empty?

      "v1=#{OpenSSL::HMAC.hexdigest('SHA256', secret, "#{timestamp.to_s.b}.".b + raw)}"
    end

    # The headers of one signed delivery of a body, as CalmLens sends them, to test a receiver.
    # @param payload [String] the raw body
    # @param delivery_id [String] the `x-calmlens-delivery` value
    # @param secret [String]
    # @param timestamp [Integer] Unix seconds
    # @return [Hash{String => String}]
    def headers(payload:, delivery_id:, secret:, timestamp: Time.now.to_i)
      {
        'content-type' => 'application/json',
        WEBHOOK_DELIVERY_HEADER => delivery_id.to_s,
        WEBHOOK_TIMESTAMP_HEADER => timestamp.to_s,
        WEBHOOK_SIGNATURE_HEADER => signature_header(payload: payload, timestamp: timestamp, secret: secret)
      }
    end

    # Whether an event is a test send from the portal or the CLI rather than a real event: its
    # `facts` hold the registered `{ key: "test", value: true }` fact.
    # @param event [Event, Hash] a parsed delivery, or a delivery body with string keys
    # @return [Boolean]
    def test_event?(event)
      facts = event['facts']
      facts.is_a?(Array) && facts.any? { |fact| (fact.is_a?(Hash) || fact.is_a?(Model)) && fact['key'] == 'test' && fact['value'] == true }
    end

    # Whether to apply `event` after `last_sequence`, the highest `resource.sequence` you have applied
    # for its resource (nil when none). Deliveries can arrive out of order: an event about a resource
    # is newer only with a higher sequence, so a retried or repeated delivery of an earlier one
    # returns false. Events about no resource have no sequence and are always new. Store the highest
    # `resource.sequence` applied per `resource.id` and ignore lower ones.
    # @param event [Event, Hash] a parsed delivery, or a delivery body with string keys
    # @param last_sequence [Integer, nil]
    # @return [Boolean]
    def newer_event?(event, last_sequence)
      resource = event['resource']
      resource.nil? || last_sequence.nil? || resource['sequence'] > last_sequence
    end

    # Converts an event from {Events#list} to the JSON body of its webhook delivery, which has the
    # same fields: `description` and `resource` are nil when absent, and `actor` is left out when
    # the event has none.
    # @param event [Event, Hash] an {Events#list} item, or an event with string or symbol keys
    # @return [Hash] `{ 'id', 'projectId', 'actor', 'type', 'severity', 'title', 'description', 'resource',
    #   'facts', 'createdAt' }`
    # @raise [InvalidArgumentError] when `event` is not an Event/Hash or is missing `id`, `type`, or `projectId`.
    def to_payload(event)
      event = event.to_h if event.is_a?(Model)
      raise Internal.invalid('event must be an Event or a Hash') unless event.is_a?(Hash)

      event = event.to_h { |key, value| [Internal.camelize(key), value] }
      %w[id type projectId].each do |field|
        raise Internal.invalid("event #{field} is required") unless event[field].is_a?(String) && !event[field].strip.empty?
      end
      facts = event['facts']
      if facts.is_a?(Array)
        facts = facts.map { |f| f.is_a?(Hash) ? f.to_h { |k, v| [Internal.camelize(k), Model.wire(v)] } : Model.wire(f) }
      end
      payload = { 'id' => event['id'], 'projectId' => event['projectId'] }
      payload['actor'] = Internal.normalize(event['actor']) if event.key?('actor')
      payload.merge('type' => event['type'], 'severity' => event['severity'], 'title' => event['title'],
                    'description' => event['description'], 'resource' => Internal.normalize(event['resource']),
                    'facts' => facts.nil? ? [] : facts, 'createdAt' => event['createdAt'])
    end

    # Checks a delivery's signature and freshness in constant time. Pass the `signature` and
    # `timestamp` header values, or the request's `headers` to read them from.
    # @param payload [String] the raw request body, exactly as received
    # @param signature [String, nil] the `x-calmlens-signature` header
    # @param timestamp [String, nil] the `x-calmlens-timestamp` header
    # @param headers [Hash, #to_hash, nil] request headers, as a Hash whose names may have any case
    #   and whose values are Strings or Arrays of repeated values (`Net::HTTPHeader#to_hash`), or a
    #   Rack env (`HTTP_X_CALMLENS_SIGNATURE`). Repeated values are joined with `,`.
    # @param secret [String] the webhook's signing secret
    # @param tolerance_seconds [Integer]
    # @param now [Integer] Unix seconds
    # @return [Boolean]
    # @raise [InvalidArgumentError] when payload is not a String, such as an already parsed Hash.
    def verify(payload:, secret:, signature: nil, timestamp: nil, headers: nil,
               tolerance_seconds: WEBHOOK_SIGNATURE_TOLERANCE_SECONDS, now: Time.now.to_i)
      raw = raw_body(payload)
      signature = header(headers, WEBHOOK_SIGNATURE_HEADER) if signature.nil?
      timestamp = header(headers, WEBHOOK_TIMESTAMP_HEADER) if timestamp.nil?
      stamp = timestamp.to_s.strip
      return false if !secret.is_a?(String) || secret.empty? || signature.to_s.empty? || !stamp.match?(/\A[0-9]+\z/)
      return false if (now.floor - Integer(stamp, 10)).abs > tolerance_seconds

      candidates = signature.to_s.split(',').map(&:strip).select { |entry| entry.start_with?('v1=') }
      return false if candidates.empty?

      expected = OpenSSL::HMAC.hexdigest('SHA256', secret, "#{stamp}.".b + raw)
      # Every candidate is compared, so the time taken does not depend on which one matches.
      candidates.map { |entry| entry.delete_prefix('v1=').downcase }.reduce(false) do |matched, candidate|
        (candidate.bytesize == expected.bytesize && OpenSSL.fixed_length_secure_compare(candidate, expected)) || matched
      end
    end

    # Verifies a delivery from its request headers. See {verify}.
    # @return [Boolean]
    def verify_request(payload:, headers:, secret:, tolerance_seconds: WEBHOOK_SIGNATURE_TOLERANCE_SECONDS,
                       now: Time.now.to_i)
      verify(payload: payload, headers: headers, secret: secret, tolerance_seconds: tolerance_seconds, now: now)
    end

    # Verifies a delivery, then parses it. Takes the options of {verify}.
    # @return [Event]
    # @raise [WebhookVerificationError] `sdk/invalid-webhook-signature` when verification fails, or
    #   `sdk/invalid-webhook-payload` when the verified body is not an event.
    def parse_event(payload:, secret:, signature: nil, timestamp: nil, headers: nil,
                    tolerance_seconds: WEBHOOK_SIGNATURE_TOLERANCE_SECONDS, now: Time.now.to_i)
      unless verify(payload: payload, signature: signature, timestamp: timestamp, headers: headers, secret: secret,
                    tolerance_seconds: tolerance_seconds, now: now)
        raise WebhookVerificationError.new(SdkErrorCodes::INVALID_WEBHOOK_SIGNATURE,
                                           'Webhook signature or timestamp did not verify')
      end

      decode_event(payload)
    end

    def decode_event(payload)
      body = JSON.parse(payload.dup.force_encoding(Encoding::UTF_8))
      reason = WebhookEventValidator.invalid_reason(body)
      raise WebhookVerificationError.new(SdkErrorCodes::INVALID_WEBHOOK_PAYLOAD, reason) if reason

      Event.new(body)
    rescue JSON::ParserError, EncodingError => e
      raise WebhookVerificationError.new(SdkErrorCodes::INVALID_WEBHOOK_PAYLOAD, 'Webhook body is not JSON'), cause: e
    end

    # A header's value, found case-insensitively; repeated values are joined with `,`.
    def header(headers, name)
      return nil if headers.nil?

      pairs = headers.respond_to?(:to_hash) ? headers.to_hash : headers.to_h
      rack = "HTTP_#{name.upcase.tr('-', '_')}"
      found = pairs.select { |key, _| key.to_s.casecmp?(name) || key.to_s == rack }.values
      return nil if found.empty?

      found.flat_map { |value| Array(value) }.join(',')
    end

    def raw_body(payload)
      return payload.b if payload.is_a?(String)

      raise Internal.invalid("Webhook payload must be the raw body String, not a #{payload.class}. " \
                             'Read request.raw_post (Rails) or request.body.read (Rack, Sinatra) before parsing.')
    end
    private_class_method :decode_event, :header, :raw_body
  end

  # Validates received webhook payloads and names the specific missing or invalid field.
  # @api private
  module WebhookEventValidator
    module_function

    def invalid_reason(body)
      return 'Webhook body is not a CalmLens event object' unless body.is_a?(Hash)

      { 'id' => String, 'type' => String, 'projectId' => String, 'createdAt' => Numeric }.each do |field, type|
        return missing_or_invalid(body, field) unless body[field].is_a?(type)
      end
      { 'severity' => [String], 'title' => [String], 'description' => [String, nil] }.each do |field, types|
        next unless body.key?(field)
        unless types.any? { |type| type.nil? ? body[field].nil? : body[field].is_a?(type) }
          return "Webhook event has invalid field '#{field}'"
        end
      end
      invalid_nested_reason(body)
    end

    def invalid_nested_reason(body)
      if body.key?('actor')
        actor = body['actor']
        return "Webhook event has invalid field 'actor'" unless actor.is_a?(Hash)
        return missing_or_invalid(actor, 'type', 'actor.type') unless actor['type'].is_a?(String)
        return "Webhook event has invalid field 'actor.id'" unless actor['id'].nil? || actor['id'].is_a?(String)
      end
      invalid_resource_reason(body['resource']) || invalid_facts_reason(body)
    end

    def invalid_resource_reason(resource)
      return nil if resource.nil?
      return "Webhook event has invalid field 'resource'" unless resource.is_a?(Hash)

      { 'kind' => String, 'id' => String, 'sequence' => Numeric }.each do |field, type|
        return missing_or_invalid(resource, field, "resource.#{field}") unless resource[field].is_a?(type)
      end
      nil
    end

    def invalid_facts_reason(body)
      return nil unless body.key?('facts')
      return "Webhook event has invalid field 'facts'" unless body['facts'].is_a?(Array)

      body['facts'].each_with_index do |fact, index|
        path = "facts[#{index}]"
        return "Webhook event has invalid field '#{path}'" unless fact.is_a?(Hash)
        return missing_or_invalid(fact, 'key', "#{path}.key") unless fact['key'].is_a?(String)
        return "Webhook event is missing required field '#{path}.value'" unless fact.key?('value')
        return "Webhook event has invalid field '#{path}.url'" if fact.key?('url') && !fact['url'].is_a?(String)
      end
      nil
    end

    def missing_or_invalid(container, key, label = key)
      container.key?(key) ? "Webhook event has invalid field '#{label}'" : "Webhook event is missing required field '#{label}'"
    end
  end
  private_constant :WebhookEventValidator

  # @see Webhooks.signature_header
  def self.create_webhook_signature_header(...) = Webhooks.signature_header(...)

  # @see Webhooks.headers
  def self.create_webhook_headers(...) = Webhooks.headers(...)

  # @see Webhooks.to_payload
  def self.to_webhook_event_payload(...) = Webhooks.to_payload(...)

  # @see Webhooks.verify
  def self.verify_webhook_signature(...) = Webhooks.verify(...)

  # @see Webhooks.verify_request
  def self.verify_webhook_request(...) = Webhooks.verify_request(...)

  # @see Webhooks.parse_event
  def self.parse_webhook_event(...) = Webhooks.parse_event(...)

  # @see Webhooks.test_event?
  def self.test_webhook_event?(...) = Webhooks.test_event?(...)

  # @see Webhooks.newer_event?
  def self.newer_event?(...) = Webhooks.newer_event?(...)

  # @see EventFacts.value
  def self.get_event_fact(...) = EventFacts.value(...)

  # @see EventFacts.values
  def self.get_event_facts(...) = EventFacts.values(...)
end
