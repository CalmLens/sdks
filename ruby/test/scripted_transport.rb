# frozen_string_literal: true

require 'calmlens'

# A client whose transport answers with a scripted sequence, for tests of what it sends.
module ScriptedTransport
  OK = '{"id":"asset","upload":{"status":"completed"},"classification":{"status":"completed","moderation":{"decision":"allowed"}}}'

  # A transport that answers with a scripted sequence and records each request.
  def scripted(*answers, **)
    sent = []
    transport = lambda do |request|
      sent << request
      answer = answers.shift || flunk('Unexpected extra request')
      raise answer if answer.is_a?(Exception)

      status, body, headers = answer
      CalmLens::Response.new(status: status, body: body, headers: headers || {})
    end
    [CalmLens::ServerClient.new(api_key: 'key', project_id: 'project', transport: transport, retry_base_delay: 0, **), sent]
  end

  # A sent request's body, with a stream read.
  def drain(request) = request.body.respond_to?(:read) ? request.body.read.to_s : request.body.to_s
end
