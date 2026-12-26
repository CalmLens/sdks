# frozen_string_literal: true

module CalmLens
  # Text moderation shortcuts. Reach it through {ServerClient#text}.
  class Text < Resource
    # The prefix of this resource's operations in Internal::OPTION_KEYS.
    OPERATIONS = 'text'

    # @api private
    def initialize(session, assets)
      super(session)
      @assets = assets
    end

    # Moderates a string as a `text/plain` asset and waits for the decision.
    # @option options [String] :text
    # @option options [String] :name the `external_id` when one is given, else `text`
    # @option options [String] :author_id who wrote the text, as for {Assets#create}
    # @option options [Hash] :context earlier posts in the conversation, as for {Assets#create}
    # @option options [Hash] :folder the folder to put the asset in, by its path, as for {Assets#create}
    # @option options [Boolean] :return_existing return the asset that already has `external_id`, as for {Assets#create}
    # @return [Asset] show it to everyone only when `classification.moderation.decision` is
    #   `allowed` or `limited` (reduce the reach of `limited` content).
    def classify(**options)
      # Within this call, assets.classify's requests report the text.classify operation.
      call(options, __method__) do
        text = options[:text]
        raise Internal.invalid('text must be a String') unless text.is_a?(String)

        external = options[:external_id]
        name = options.fetch(:name) { external.is_a?(String) && !external.empty? ? external : 'text' }
        @assets.classify(**options.except(:text), name: name,
                                                  content: { plain_text: text, type: 'text/plain' })
      end
    end
  end
end
