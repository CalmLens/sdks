# frozen_string_literal: true

# The mock-scenarios.json steps that shape what the mock's requests meet: injected failures and
# served URLs, and browser uploads through an uploader. Only contract_test.rb uses it.
module MockRequestSteps
  REQUEST_STEPS = %w[mock.failNext mock.failRequests mock.clearFailures mock.serveUrl mock.receiveUploaderUpload].freeze

  # Runs one of REQUEST_STEPS: the received asset's JSON for an uploader upload, else nil.
  def run_request_step(mock, operation, args)
    failure = { operation: args['operation'], details: args['details'], retry_after: args['retryAfter'] }
    case operation
    # `times` only when the step gives it, so its default is the method's own.
    when 'mock.failNext' then mock.fail_next_request(args['failure'], **failure, **args.slice('times').transform_keys(&:to_sym))
    when 'mock.failRequests' then mock.fail_requests(args['failure'], **failure)
    when 'mock.clearFailures' then mock.clear_failures
    when 'mock.serveUrl'
      content = args.fetch('content')
      mock.serve_url(args['url'], content: content['base64'].unpack1('m0'), type: content['type'])
    when 'mock.receiveUploaderUpload' then return JSON.parse(JSON.generate(receive_uploader_upload(mock, args)))
    end
    nil
  end

  # `mock.receiveUploaderUpload`: a browser's upload through the uploader, without a token.
  def receive_uploader_upload(mock, args)
    content = args.fetch('content')
    mock.receive_uploader_upload(args['uploaderId'], content['base64'].unpack1('m0'),
                                 name: args['name'], content_type: content['type'], wait: args['wait'] != false)
  end
end
