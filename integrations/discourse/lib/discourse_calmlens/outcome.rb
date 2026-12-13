# frozen_string_literal: true

module DiscourseCalmLens
  # What a post's CalmLens decisions mean for the forum. A post is shown when every part of it
  # (its text and each uploaded image) is `allowed` or `limited`. Discourse has no age check, so
  # `age-restricted` is held like `blocked` and `purged`. A part CalmLens hasn't decided yet is
  # pending: the post is shown, or held when the forum holds undecided posts, until the decision
  # arrives by webhook.
  module Outcome
    SHOWN = %w[allowed limited].freeze
    HELD = %w[age-restricted blocked purged].freeze

    module_function

    # @param decision [String, nil] `classification.moderation.decision`
    # @return [Symbol] `:show`, `:hold` or `:pending` (nil or a status this plugin doesn't know)
    def of(decision)
      return :show if SHOWN.include?(decision)
      return :hold if HELD.include?(decision)

      :pending
    end

    # The post's outcome from its parts' decisions: `:hold` when any part is held, else `:pending`
    # when any part is undecided, else `:show`.
    # @param decisions [Array<String, nil>]
    # @return [Symbol]
    def combine(decisions)
      outcomes = decisions.map { |decision| of(decision) }
      return :hold if outcomes.include?(:hold)
      return :pending if outcomes.include?(:pending)

      :show
    end

    # Whether a post with this outcome is held, given the forum's choice for undecided posts.
    # @param outcome [Symbol]
    # @param hold_pending [Boolean]
    def held?(outcome, hold_pending:)
      outcome == :hold || (outcome == :pending && hold_pending)
    end
  end
end
