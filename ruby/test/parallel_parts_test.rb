# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'
require 'digest'
require 'json'
require 'stringio'
require 'uri'

# Uploads with checksums, and whose parts are sent several at once.
class ParallelPartsTest < Minitest::Test
  MIB = 1024 * 1024
  PART = 5 * MIB
  API_KEY = 'clsk_use_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHabcdef'

  # Answers one upload as the API does for `parallelParts`: parts arrive in any order, and the one that
  # makes the file whole completes it.
  class PartsAPI
    attr_reader :parts, :keys, :sent, :listed, :first
    # `refuse` is the part answered with an error; `together` holds parts 2 to 5 until that many wait.
    attr_accessor :refuse, :together

    def initialize(count)
      @count = count
      @parts = {}
      @keys = {}
      @sent = []
      @listed = 0
      @waiting = 0
      @lock = Mutex.new
      @arrived = ConditionVariable.new
    end

    def file = @parts.sort.map(&:last).join

    def call(request)
      uri = URI(request.url)
      query = URI.decode_www_form(uri.query.to_s).to_h
      body = request.body.respond_to?(:read) ? request.body.read.to_s : request.body.to_s
      status, answer = answer(request, uri.path, query, body.b)
      CalmLens::Response.new(status: status, body: JSON.generate(answer), headers: {})
    end

    private

    def answer(request, path, query, body)
      if request.method == 'GET' && path.end_with?('/parts')
        @listed += 1
        return [200, { parts: @parts.map { |number, part| { partNumber: number, sha256: Digest::SHA256.hexdigest(part) } } }]
      end
      return [200, asset] if request.method == 'GET' || request.headers['Idempotency-Replay-Only'] == 'true'

      number = query['partNumber'].to_i
      if number == 1
        @first = query
        body = CalmLens::Testing::FakeAPI.upload_form(body, request.headers['Content-Type']).last.b
      end
      @lock.synchronize { store(request, query, number, body) }
    end

    def store(request, query, number, body)
      wait_for_others if number.between?(2, 5)
      raise "part #{number} was sent with another checksum" unless query['sha256'] == Digest::SHA256.hexdigest(body)
      return [400, { code: 'upload/checksum-mismatch' }] if number == @refuse

      @sent << number
      @parts[number] = body
      @keys[number] = request.headers['Idempotency-Key']
      [200, asset]
    end

    def wait_for_others
      return unless @together

      @waiting += 1
      @arrived.broadcast
      @arrived.wait(@lock, 10) || raise('parts were sent one at a time') while @waiting < @together
    end

    def asset
      done = @parts.size == @count
      { id: 'asset-1', upload: { status: done ? 'completed' : 'uploading', partsReceived: done ? nil : @parts.size,
                                 expiresAt: done ? nil : 1 },
        classification: { status: 'pending', moderation: { decision: nil } } }
    end
  end

  def file_of(length) = Array.new((length / 4.0).ceil) { |index| index }.pack('N*').byteslice(0, length)
  def sum(bytes) = Digest::SHA256.hexdigest(bytes)

  def client_of(api, **)
    CalmLens::ServerClient.new(api_key: 'key', project_id: 'p', part_size_bytes: PART, transport: api, **)
  end

  def refused(code, type = CalmLens::APIError, &)
    assert_equal code, assert_raises(type, &).code
  end

  def test_later_parts_are_sent_together_with_their_checksums
    api = PartsAPI.new(6)
    api.together = 4
    file = file_of(27 * MIB)
    seen = Queue.new
    client = client_of(api, on_request: ->(event) { seen << event[:operation] })
    asset = client.assets.create(name: 'clip.mp4', content: { data: StringIO.new(file), type: 'video/mp4', sha256: sum(file) },
                                 request_options: { idempotency_key: 'K' })
    assert_equal 'completed', asset.upload.status
    assert_equal sum(file), sum(api.file)
    assert_equal({ 1 => 'K', **(2..6).to_h { |number| [number, "K:part-#{number}"] } }, api.keys.sort.to_h)
    assert_equal ['true', sum(file)], api.first.values_at('parallelParts', 'totalSha256')
    assert_equal ['assets.create', *['assets.uploadPart'] * 5], Array.new(seen.size) { seen.pop }
  end

  def test_a_resumed_upload_lists_its_parts_and_sends_only_the_missing_ones
    api = PartsAPI.new(6)
    api.refuse = 3
    file = file_of(27 * MIB)
    client = client_of(api)
    options = { name: 'clip.mp4', content: { data: file, type: 'video/mp4' }, request_options: { idempotency_key: 'K' } }
    refused('upload/checksum-mismatch') { client.assets.create(**options) }
    assert_equal 0, api.listed
    had = api.parts.keys
    api.refuse = nil
    api.sent.clear
    assert_equal 'completed', client.assets.create(**options).upload.status
    assert_equal [(1..6).to_a - had, 1], [api.sent.sort, api.listed]
    assert_equal sum(file), sum(api.file)
  end

  def test_checksums_and_parallel_parts_on_uploads_sent_by_hand
    queries = []
    client = client_of(lambda do |request|
      queries << URI.decode_www_form(URI(request.url).query.to_s).to_h
      body = { id: 'a', upload: { status: 'uploading', expiresAt: 5 },
               classification: { status: 'queued', moderation: { decision: nil } } }
      CalmLens::Response.new(status: 200, body: JSON.generate(body), headers: {})
    end)
    asset = client.assets.create(name: 'a', part: { data: 'first', type: 'image/png', sha256: 'aa' }, total_size_in_bytes: 7,
                                 total_sha256: 'bb', parallel_parts: true)
    assert_equal 5, asset.upload.expires_at
    assert_equal %w[aa bb true], queries.first.values_at('sha256', 'totalSha256', 'parallelParts')
    client.assets.upload_part('a', part: { data: 'ab', part_number: 2, sha256: 'cc' })
    client.assets.create(name: 'a', content: { data: 'whole', type: 'image/png', sha256: 'dd' })
    assert_equal(%w[cc dd], queries.drop(1).map { |query| query['sha256'] })

    [-> { client.assets.create(name: 'a', content: { data: 'x', type: 'image/png' }, parallel_parts: true) },
     -> { client.assets.create(name: 'a', content: { data: 'x', type: 'image/png' }, total_sha256: 'aa') },
     -> { client.assets.create(name: 'a', content: { plain_text: 'x', sha256: 'aa' }) },
     -> { client.assets.upload_part('a', part: { plain_text: 'x', part_number: 2, sha256: 'aa' }) }].each do |call|
      refused('sdk/invalid-argument', CalmLens::InvalidArgumentError, &call)
    end
    assert_equal 3, queries.size
  end

  # The mock's upload of an 11 MiB file whose checksum is declared as `whole`.
  def start(mock, file, whole)
    first = file.byteslice(0, PART)
    mock.assets.create(name: 'clip.mp4', part: { data: first, type: 'video/mp4', sha256: sum(first) },
                       total_size_in_bytes: file.bytesize, total_sha256: whole, parallel_parts: true)
  end

  def test_the_mock_takes_parts_of_a_parallel_upload_in_any_order
    mock = CalmLens::MockServerClient.new
    file = file_of(11 * MIB)
    last = file.byteslice((2 * PART)..)
    asset = start(mock, file, sum(file))
    assert_operator asset.upload.expires_at, :>, asset.created_at
    send = lambda { |number, data, checksum = sum(data)|
      mock.assets.upload_part(asset.id, part: { data:, part_number: number, sha256: checksum })
    }
    refused('upload/checksum-mismatch') { send.call(3, last, sum(file)) }
    third = send.call(3, last)
    assert_equal ['uploading', 2], [third.upload.status, third.upload.parts_received]
    refused('upload-part/conflict') { send.call(3, 'x' * last.bytesize) }
    done = send.call(2, file.byteslice(PART, PART))
    assert_equal ['completed', nil, file.bytesize], [done.upload.status, done.upload.expires_at, done.content.size_in_bytes]
  end

  def test_the_mock_removes_a_file_that_is_not_the_one_declared
    mock = CalmLens::MockServerClient.new
    file = file_of(11 * MIB)
    asset = start(mock, file, sum('another file'))
    mock.assets.upload_part(asset.id, part: { data: file.byteslice(PART, PART), part_number: 2 })
    refused('upload/checksum-mismatch') { mock.assets.upload_part(asset.id, part: { data: file.byteslice((2 * PART)..), part_number: 3 }) }
    refused('asset/not-found') { mock.assets.retrieve(asset.id) }
  end

  def upload_claims(**upload)
    token = CalmLens::MockServerClient.sign_client_token(
      API_KEY, { project_id: 'p', upload: { uploader_id: 'uploader-1', single_use: false, **upload } }, now: 0
    ).token
    JSON.parse(token.delete_prefix('clct_').split('.').first.tr('-_', '+/').unpack1('m'))['u']
  end

  def test_an_upload_token_fixes_its_asset
    claims = upload_claims(name: 'photo.jpg', visibility: 'private', processing_options: { retain_content: true },
                           max_size_in_bytes: 1024, allowed_content_types: %w[image/jpeg image/png],
                           metadata: { 'order_id' => 7 }, tags: ['source'], policy_id: 'pol_1')
    assert_equal({ 'u' => 'uploader-1', 'l' => 'photo.jpg', 'v' => 'private', 'o' => { 'retainContent' => true }, 's' => 1024,
                   'c' => 'image/jpeg,image/png', 'm' => { 'order_id' => 7 }, 'g' => ['source'], 'y' => 'pol_1' }, claims)
  end

  def test_an_upload_token_the_api_would_refuse_is_not_signed
    [{ name: ' ' }, { name: 'x' * 1025 }, { visibility: 'hidden' }, { processing_options: [] }, { max_size_in_bytes: 0 },
     { allowed_content_types: [] }, { allowed_content_types: ['not a type'] }, { metadata: { 'a' => 'x' * 8192 } },
     { metadata: [] }, { tags: [''] }, { tags: ['a'] * 101 }, { policy_id: ' ' }, { policy_id: 'p' * 65 }].each do |upload|
      refused('sdk/invalid-argument', CalmLens::InvalidArgumentError) { upload_claims(**upload) }
    end
  end

  def test_the_mock_moderates_an_upload_with_its_tokens_policy
    mock = CalmLens::MockServerClient.new(api_key: CalmLens::MockServerClient.create_api_key)
    policy = mock.policies.create(preset_id: 'children-platform')
    uploader = mock.uploaders.ensure(uploaders: [{ key: 'photos', name: 'Photos', access: 'token' }]).uploaders[0]
    upload = lambda do |policy_id|
      token = mock.client_tokens.sign(upload: { uploader_id: uploader.id, policy_id: policy_id }).token
      mock.receive_uploader_upload(uploader.id, 'png', name: 'photo.png', content_type: 'image/png', client_token: token)
    end
    assert_equal policy.id, upload.call(policy.id).policy_id
    refused(CalmLens::ErrorCodes::POLICY_NOT_FOUND) { upload.call("pol_#{'0' * 20}") }
  end
end
