# frozen_string_literal: true

require 'minitest/autorun'
require 'calmlens'
require 'calmlens/testing'
require 'logger'
require 'stringio'
require_relative 'contract_fixtures'

class ServerTimingTest < Minitest::Test
  include ContractFixtures

  OK = '{"id":"asset","upload":{"status":"completed"},"classification":{"status":"completed","moderation":{"decision":"allowed"}}}'

  # packages/sdk-contract/serverTiming.ts: the timing every SDK reads from a Server-Timing header.
  def test_headers_parse_into_the_shared_timing
    fixture('server-timing')['parse'].each do |example|
      timing = CalmLens::ServerTiming.parse(example['header'])
      got = timing && { 'totalMs' => timing.total_ms, 'phases' => timing.phases, 'cold' => timing.cold? }
      if example['expected'].nil?
        assert_nil got, example['name']
      else
        assert_equal example['expected'], got, example['name']
      end
    end
  end

  def test_client_overhead_is_the_rest_of_the_attempt
    fixture('server-timing')['overhead'].each do |example|
      overhead = CalmLens::ServerTiming.client_overhead_ms(example['durationMs'].to_f,
                                                           CalmLens::ServerTiming.parse(example['header']))
      if example['clientOverheadMs'].nil?
        assert_nil overhead, example['header'].inspect
      else
        assert_in_delta example['clientOverheadMs'], overhead, 1e-9, example['header'].inspect
      end
    end
  end

  # A client whose transport answers with `answer` (raising it when it is an exception).
  def scripted(answer, **)
    transport = lambda do |_request|
      raise answer if answer.is_a?(Exception)

      status, body, headers = answer
      CalmLens::Response.new(status: status, body: body, headers: headers || {})
    end
    CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: transport, max_retries: 0, **)
  end

  def test_an_attempt_with_server_timing_splits_server_time_from_client_overhead
    events = []
    header = 'total;dur=0.5, db;dur=0.1;desc="4", moderation;dur=0.3, cold;dur=0'
    log = StringIO.new
    # The attempt outlasts the server's total, so some of it was spent outside CalmLens.
    slow = lambda do |_request|
      sleep 0.005
      CalmLens::Response.new(status: 200, body: OK, headers: { 'Server-Timing' => header })
    end
    client = CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: slow, logger: Logger.new(log),
                                        on_request: ->(event) { events << event })
    asset = client.assets.retrieve('asset')
    timing = events.first[:server_timing]
    assert_equal [0.5, { 'db' => 0.1, 'moderation' => 0.3 }, true], [timing.total_ms, timing.phases, timing.cold?]
    assert_equal timing, asset.last_response.server_timing
    assert_equal events.first[:client_overhead_ms], asset.last_response.client_overhead_ms
    assert_operator events.first[:client_overhead_ms], :>=, 4.5
    # Every duration is in milliseconds: the attempt took at least the transport's 5 ms.
    assert_operator events.first[:duration_ms], :>=, 5
    assert_in_delta events.first[:duration_ms] - 0.5, events.first[:client_overhead_ms], 0.001
    assert_match(/server=1ms \(moderation 0, db 0\) client=\d+ms cold=true/, log.string)
  end

  def test_an_api_error_carries_the_final_attempts_timing
    client = scripted([404, '{"code":"asset/not-found"}', { 'Server-Timing' => 'total;dur=60000' }])
    error = assert_raises(CalmLens::NotFoundError) { client.assets.retrieve('asset') }
    assert_in_delta 60_000.0, error.server_timing.total_ms
    # The server's total can exceed the client's clock; the overhead never goes negative.
    assert_in_delta 0.0, error.client_overhead_ms
  end

  def test_a_timeout_has_no_server_timing
    events = []
    client = scripted(Timeout::Error.new, on_request: ->(event) { events << event })
    error = assert_raises(CalmLens::TimeoutError) { client.assets.retrieve('asset') }
    assert_equal [nil, nil], [error.server_timing, error.client_overhead_ms]
    assert_equal [nil, nil], events.first.values_at(:server_timing, :client_overhead_ms)
  end

  def test_last_response_timing_is_nil_without_server_timing_header_and_defaults_to_nil
    client = scripted([200, OK, {}])
    asset = client.assets.retrieve('asset')
    assert_nil asset.last_response.server_timing
    assert_nil asset.last_response.client_overhead_ms

    compat = CalmLens::LastResponse.new(status: 200, headers: {}, request_id: 'r', idempotency_key: nil)
    assert_nil compat.server_timing
    assert_nil compat.client_overhead_ms
  end

  def test_the_mock_reports_server_timing_as_live_requests_do
    events = []
    mock = CalmLens::MockServerClient.new(on_request: ->(event) { events << event })
    page = mock.assets.list
    refute_nil page.last_response.server_timing
    refute_nil page.last_response.client_overhead_ms
    error = assert_raises(CalmLens::NotFoundError) { mock.assets.retrieve('asset_00000000000000000000') }
    mock.fail_next_request('transport-error')
    assert_raises(CalmLens::ConnectionError) { mock.assets.list }
    [events[1], { server_timing: error.server_timing, client_overhead_ms: error.client_overhead_ms }].each do |timed|
      timing = timed[:server_timing]
      refute_nil timing
      assert_equal [{}, false], [timing.phases, timing.cold]
      assert_operator timing.total_ms, :>=, 0
      refute_nil timed[:client_overhead_ms]
    end
    first = events[1]
    assert_operator first[:server_timing].total_ms, :<=, first[:duration_ms]
    assert_in_delta first[:duration_ms] - first[:server_timing].total_ms, first[:client_overhead_ms], 0.001
    # A simulated network failure gets no response, so no timing, as live.
    assert_equal [nil, nil], events.last.values_at(:server_timing, :client_overhead_ms)
  end
end
