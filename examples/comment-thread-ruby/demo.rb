# frozen_string_literal: true

# Demo mode for Calmthread, loaded only when CALMLENS_DEMO=1 (and by the tests). It uses the
# SDK's offline MockServerClient, which the live code path never loads.
require 'calmlens/testing'
require 'securerandom'
# app.rb loads this file after defining the app; required on its own (tests), it loads app.rb.
require_relative 'app' unless defined?(Calmthread::App)

module Calmthread
  module Demo
    # The outcome each field gets for each demo outcome.
    OUTCOMES = {
      'clean' => %w[allowed allowed],
      'held' => %w[allowed blocked],
      'name-held' => %w[blocked allowed],
      'error' => %w[allowed failed]
    }.freeze
    # The category the demo's simulated policy flags for a blocked field.
    FLAGGED = { 'held' => 'harassment', 'name-held' => 'profanity' }.freeze
    NOTES = { 'allowed' => 'Friendly banter in context.', 'blocked' => 'Personal attack on another member.' }.freeze

    # Replies the demo thread starts with, posted by other people through the same submit path.
    # [name, text, outcome, minutes ago]; the held one is then approved by the simulated reviewer.
    SEED = [
      ['Jonas Weber', 'A ten-minute walk before opening the laptop. No podcast, no music, just the street waking up.', 'clean', 82],
      ['Theo', 'Honestly, my coffee machine dying. Walking to the café forced me outside every morning. ' \
               'Ten out of ten, would break an appliance again.', 'held', 48],
      ['Sam Okafor', 'Batch-cooking lunches on Sunday. Not glamorous, but I stopped losing every lunch break to deciding what to eat.', 'clean', 26]
    ].freeze

    # Fills a new demo thread with other people's replies, one of them held and then approved.
    def self.seed(app)
      discussion = app.discussion
      SEED.each do |name, text, outcome, minutes|
        discussion.submit(name, text, outcome, author: "demo-#{name}", at: Time.now - (minutes * 60))
        reply = discussion.replies.first
        discussion.moderator.review(reply, 'allow', app.feed) if reply[:state] == :held
      end
    end

    # Moderates through the SDK's stateful offline mock: uploads are stored, retrieved and
    # deleted by the real client code, but the outcome is the one chosen in the form. Nothing is
    # classified: there is no keyword matching and no moderation model.
    class Moderator < Calmthread::Moderator
      def initialize
        @outcomes = {}
        @outcome_lock = Mutex.new
        super(client: CalmLens::MockServerClient.new(moderate: method(:outcome)))
      end

      def demo? = true

      # The feed starts at the mock's current cursor, so only simulated decisions are read.
      def start_cursor = client.events.list(since: (Time.now.to_f * 1000).to_i)['nextCursor']

      def moderate_reply(reply_id, fields, demo_result = 'clean')
        @outcome_lock.synchronize { @outcomes[reply_id] = demo_result }
        super
      ensure
        @outcome_lock.synchronize { @outcomes.delete(reply_id) }
      end

      # Simulates a portal decision: the mock's asset statuses change and an `asset.allowed`
      # or `asset.blocked` event joins its events feed. The app then applies it through the
      # same events-feed code it uses in live mode. Returns the notice key.
      def review(reply, decision, feed)
        status = { 'allow' => 'allowed', 'block' => 'blocked' }[decision]
        raise InputError, 'Choose allow or block.' unless status

        type = "asset.#{status}"
        ids = reply[:asset_ids]
        note = NOTES.fetch(status)
        targets = status == 'allowed' ? reply[:held_fields] : reply[:held_fields].first(1)
        targets.each do |field|
          id = ids.fetch(field)
          moderation = client.state.assets.fetch(id)['classification']['moderation']
          previous = moderation['decision']
          at = (Time.now.to_f * 1000).to_i
          reviewer = { 'type' => 'user', 'id' => nil, 'name' => nil }
          # As the API records it: the reviewer's decision is in force, with the categories they picked (none here).
          moderation.merge!('decision' => status, 'decidedBy' => 'reviewer', 'flaggedCategories' => [],
                            'review' => { 'decision' => status, 'categories' => [], 'note' => note, 'at' => at,
                                          'actor' => reviewer.dup, 'reviewId' => nil, 'appealId' => nil })
          moderation['history'] << { 'type' => 'decided', 'at' => at, 'decision' => status,
                                     'previousDecision' => previous, 'applied' => true, 'note' => note,
                                     'categories' => [], 'reviewId' => nil, 'appealId' => nil, 'actor' => reviewer }
          client.enqueue_event(type: type, asset_id: id, title: EVENT_LABELS[type], actor: { type: 'user', id: nil }, facts: [
                                 { key: 'asset-type', value: 'text' },
                                 { key: 'note', value: note }
                               ])
        end
        feed.sync(client)
        "demo-#{status}"
      end

      private

      # "CalmLens unavailable" runs against a separate mock whose only response is a
      # connection failure, so it never disturbs the shared one.
      def client_for(reply_id)
        return @client unless @outcome_lock.synchronize { @outcomes[reply_id] } == 'unavailable'

        CalmLens::MockServerClient.new.enqueue_error(Errno::ECONNREFUSED.new)
      end

      # The mock's `moderate:` callback: the outcome chosen in the form for this field.
      def outcome(input)
        reply_id, field = input.asset['externalId'].to_s.split(':', 2)
        choice = @outcome_lock.synchronize { @outcomes[reply_id] } || 'clean'
        outcome = OUTCOMES.fetch(choice, OUTCOMES['clean'])[field == 'name' ? 0 : 1]
        return outcome unless outcome == 'blocked'

        # A blocked field is one the project's policy blocked; the report names the flagged category.
        CalmLens::MockDecision.of('blocked').flag(FLAGGED.fetch(choice), 0.9)
      end
    end
  end
end
