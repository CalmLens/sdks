# frozen_string_literal: true

module CalmLens
  # How long CalmLens spent on one response, from its `Server-Timing` header. The rest of an
  # attempt's time (network, TLS, sending the body, the caller's machine) is its `client_overhead_ms`.
  #
  # @!attribute [r] total_ms
  #   @return [Float] milliseconds the API spent handling the request, from receiving it to answering.
  # @!attribute [r] phases
  #   @return [Hash{String => Float}] milliseconds of each named part of that time, such as `db`,
  #     `moderation` or `upload-body`.
  # @!attribute [r] cold
  #   @return [Boolean] true when the request was the first one a freshly started API instance handled.
  ServerTiming = Data.define(:total_ms, :phases, :cold) do
    alias_method :cold?, :cold

    # The timing a `Server-Timing` header value holds, or nil when it is missing or empty or has no
    # `total` with a valid `dur`. Never raises: metrics it can't read are left out.
    # @param value [String, nil]
    # @return [ServerTiming, nil]
    def self.parse(value)
      return nil unless value.is_a?(String)

      # Each metric's name and its valid `dur` (nil without one); the first metric of a name counts.
      metrics = {}
      split(value, ',').each do |metric|
        name, *params = split(metric, ';').map { |part| trim(part) }
        metrics[name] = duration(params) unless name.empty? || metrics.key?(name)
      end
      total = metrics['total']
      return nil unless total

      phases = metrics.reject { |name, ms| ms.nil? || %w[total cold].include?(name) }
      new(total_ms: total, phases: phases.freeze, cold: metrics.key?('cold'))
    end

    # `server=380ms (db 120, moderation 210) client=860ms `: the server's total, its three largest
    # phases and the client overhead, for the log.
    # @api private
    def summary(client_overhead_ms)
      largest = phases.max_by(3) { |_, ms| ms }.map { |name, ms| "#{name} #{ms.round}" }
      breakdown = largest.empty? ? '' : " (#{largest.join(', ')})"
      "server=#{total_ms.round}ms#{breakdown} client=#{client_overhead_ms.round}ms #{'cold=true ' if cold}"
    end

    # The part of an attempt spent outside CalmLens, never negative, or nil without timing.
    # @api private
    def self.client_overhead_ms(duration_ms, timing)
      timing && [duration_ms - timing.total_ms, 0.0].max
    end

    # Splits on `separator` outside quoted strings.
    def self.split(value, separator)
      parts = []
      current = +''
      quoted = escaped = false
      value.each_char do |character|
        if escaped
          escaped = false
        elsif quoted && character == '\\'
          escaped = true
        elsif character == '"'
          quoted = !quoted
        elsif character == separator && !quoted
          parts << current
          current = +''
          next
        end
        current << character
      end
      parts << current
    end

    # The value of a metric's first `dur` parameter, when it is a valid duration.
    def self.duration(params)
      seen = {}
      params.each do |param|
        key, _, raw = param.partition('=')
        key = trim(key).downcase
        next if seen.key?(key)

        seen[key] = true
        return Float(trim(raw)) if key == 'dur' && trim(raw).match?(/\A[0-9]+(\.[0-9]+)?\z/)
      end
      nil
    end

    def self.trim(text) = text.gsub(/\A[ \t]+|[ \t]+\z/, '')
    private_class_method :split, :duration, :trim
  end
end
