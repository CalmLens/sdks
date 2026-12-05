# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'stringio'

# Upload sizes, part numbers and types are the API's to judge: the client sends them as given.
class UploadLimitsTest < Minitest::Test
  OK = '{"id":"asset","upload":{"status":"completed"},"classification":{"status":"completed","moderation":{"decision":"allowed"}}}'
  MIB = 1024 * 1024

  # A transport that answers each request with OK and records it.
  def recording(**)
    sent = []
    transport = lambda do |request|
      sent << request
      CalmLens::Response.new(status: 200, body: OK, headers: {})
    end
    [CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: transport, retry_base_delay: 0, **), sent]
  end

  def query(request) = URI.decode_www_form(URI(request.url).query.to_s).to_h

  def test_upload_sizes_and_part_numbers_are_left_to_the_api
    client, sent = recording(part_size_bytes: 64 * MIB)
    # A non-final first part under 5 MiB, numbered 2.
    client.assets.create(name: 'x.mp4', part: { data: 'x' * MIB, type: 'video/mp4', part_number: 2 })
    assert_equal %w[2 false], query(sent.last).values_at('partNumber', 'isFinal')
    # A later part numbered 0, whose declared size isn't its length: the measured length is sent.
    client.assets.upload_part('asset', part: { data: 'x', part_number: 0, size_in_bytes: 5 })
    assert_equal %w[0 1], query(sent.last).values_at('partNumber', 'sizeInBytes')
    # A stream declared larger than the API takes in one request is sent with its declared length.
    client.assets.create(name: 'big.png', content: { data: StringIO.new(''), size_in_bytes: 11 * MIB, type: 'image/png' })
    assert_equal (11 * MIB).to_s, query(sent.last)['sizeInBytes']
    assert_equal 3, sent.size
  end

  def test_an_upload_needs_a_type_and_any_type_is_sent
    client, sent = recording
    [{ data: 'x' }, { data: 'x', type: '' }, { data: 'x', type: nil }].each do |content|
      error = assert_raises(CalmLens::InvalidArgumentError, content.inspect) { client.assets.create(name: 'x', content: content) }
      assert_equal [CalmLens::ErrorCodes::UPLOAD_UNSUPPORTED_TYPE, nil], [error.code, error.status]
    end
    assert_empty sent
    client.assets.create(name: 'x', content: { data: 'x', type: 'application/octet-stream' })
    assert_equal 'application/octet-stream', query(sent.last)['contentType']
  end
end
