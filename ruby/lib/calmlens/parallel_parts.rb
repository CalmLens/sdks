# frozen_string_literal: true

require 'digest'

module CalmLens
  # Sends the later parts of an upload several at once, for {Assets}.
  # @api private
  module ParallelParts
    # How many parts of one upload are sent at once.
    LIMIT = 4
    # What a thread sending a part takes from the call's own: its operation, deadline and wrapping.
    CALL_KEY = /\Acalmlens_(?:operation|resource_call|deadline_)/

    private

    # Sends parts 2 to `count` of an upload started with `parallelParts`, each with its checksum, and
    # returns the completed asset. A `resumed` upload sends only the parts the API doesn't have. The
    # first failure stops the rest.
    def send_parts_together(asset_id, count, piece, key, request_options, resumed:)
      stored = resumed ? stored_parts(asset_id, request_options) : {}
      numbers = Queue.new
      (2..count).each { |number| numbers << number }
      reading = Mutex.new
      sent, error = in_threads([LIMIT, count - 1].min, numbers) do |number|
        # An IO has one position, so parts are read one at a time.
        bytes = reading.synchronize { piece.call(number).read_all }
        checksum = Digest::SHA256.hexdigest(bytes)
        next if stored.key?(number) && [nil, checksum].include?(stored[number])

        options = request_options.merge(idempotency_key: "#{key}:part-#{number}")
        as_operation('assets.uploadPart') do
          send_part(asset_id, number, number == count, UploadBody.new(bytes), nil, options, checksum: checksum)
        end
      end
      completed = sent.find { |asset| asset.upload.status == 'completed' }
      return completed if completed
      raise error if error

      # Every part arrived, but the response that completed the upload was lost.
      read_back(asset_id, request_options)
    rescue APIError => e
      raise unless e.code == ErrorCodes::UPLOAD_NOT_OPEN

      asset = read_back(asset_id, request_options)
      raise e unless asset.upload.status == 'completed'

      asset
    end

    # The checksums (nil for a part sent without one) of the parts an unfinished upload has, by number.
    def stored_parts(asset_id, request_options)
      as_operation('assets.uploadPart') do
        listed = request('GET', "/assets/#{Internal.segment(asset_id)}/parts",
                         request_options: request_options.except(:idempotency_key))
        listed.fetch('parts').to_h { |part| [part['partNumber'], part['sha256']] }
      end
    end

    def read_back(asset_id, request_options)
      as_operation('assets.retrieve') { get_asset(asset_id, request_options.except(:idempotency_key)) }
    end

    # Yields each of `items` in up to `limit` threads until one raises: what the block returned, without
    # nils, and the first error.
    def in_threads(limit, items)
      call_keys = Thread.current.keys.grep(CALL_KEY).to_h { |name| [name, Thread.current[name]] }
      sent = Queue.new
      errors = Queue.new
      threads = Array.new(limit) do
        Thread.new do
          call_keys.each { |name, value| Thread.current[name] = value }
          while errors.empty? && (item = next_item(items))
            result = yield(item)
            sent << result if result
          end
        rescue StandardError => e
          errors << e
        end
      end
      threads.each(&:join)
      [Array.new(sent.size) { sent.pop }, errors.empty? ? nil : errors.pop]
    ensure
      # A call stopped from outside, as by Timeout, stops its parts too.
      threads&.each(&:kill)
    end

    def next_item(items)
      items.pop(true)
    rescue ThreadError
      nil
    end
  end
  private_constant :ParallelParts
end
