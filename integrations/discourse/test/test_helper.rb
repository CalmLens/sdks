# frozen_string_literal: true

require "minitest/autorun"
require "calmlens/testing"
require_relative "../lib/discourse_calmlens"

# A mock CalmLens API that blocks text and images containing "blocked" and leaves those containing
# "pending" undecided.
module MockCalmLens
  def self.client
    CalmLens::MockServerClient.new(
      moderate:
        lambda do |input|
          content = input.content.text || input.content.bytes.to_s
          if content.include?("blocked")
            "blocked"
          elsif content.include?("pending")
            "pending"
          else
            "allowed"
          end
        end,
    )
  end

  def self.uploads(mock)
    mock.requests.select { |request| request.method == "POST" && request.path.end_with?("/assets") }
  end
end
