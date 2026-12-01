# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'stringio'

# The API's upload size limits, checked before any of an upload is sent.
class UploadLimitsTest < Minitest::Test
  OK = '{"id":"asset","upload":{"status":"completed"},"classification":{"status":"completed","moderation":{"decision":"allowed"}}}'

  # A transport that answers with a scripted sequence and records each request.
  def scripted(*answers, **)
    sent = []
    transport = lambda do |request|
      sent << request
      status, body = answers.shift || flunk('Unexpected extra request')
      CalmLens::Response.new(status: status, body: body, headers: {})
    end
    [CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: transport, retry_base_delay: 0, **), sent]
  end

  def test_oversized_one_request_uploads_are_refused_before_sending
    # With the largest part size, none of these is split into parts.
    client, sent = scripted([200, OK], part_size_bytes: 64 * 1024 * 1024)
    mib = 1024 * 1024
    { 'image/png' => (10 * mib) + 1, 'video/mp4' => (50 * mib) + 1, 'application/pdf' => (2000 * mib) + 1,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => (50 * mib) + 1,
      'text/plain' => (5000 * mib) + 1 }.each do |type, size|
      error = assert_raises(CalmLens::InvalidArgumentError, type) do
        client.assets.create(name: 'big', content: { data: StringIO.new(''), size_in_bytes: size, type: type })
      end
      assert_equal [CalmLens::ErrorCodes::UPLOAD_TOO_LARGE, { 'limitBytes' => size - 1, 'source' => 'plan' }], [error.code, error.details]
    end
    assert_empty sent
    client.assets.create(name: 'x.png', content: { data: 'x' * (10 * mib), type: 'image/png' })
    assert_equal 1, sent.size
  end

  def test_document_totals_over_their_limits_are_refused_before_the_first_part
    client, sent = scripted([200, OK], [200, OK], [200, OK])
    mib = 1024 * 1024
    first_part = lambda do |type, total|
      client.assets.create(name: 'doc', part: { data: 'x' * (5 * mib), type: type }, total_size_in_bytes: total)
    end
    { 'application/pdf' => 2000 * mib, 'application/vnd.ms-excel' => 50 * mib }.each do |type, limit|
      error = assert_raises(CalmLens::InvalidArgumentError, type) { first_part.call(type, limit + 1) }
      assert_equal [CalmLens::ErrorCodes::UPLOAD_TOO_LARGE, { 'limitBytes' => limit, 'source' => 'plan' }], [error.code, error.details]
    end
    assert_empty sent
    { 'Application/PDF; charset=binary' => 2000 * mib, 'application/vnd.oasis.opendocument.text' => 50 * mib,
      'text/plain' => (50 * mib) + 1 }.each { |type, total| first_part.call(type, total) }
    assert_equal 3, sent.size
  end
end
