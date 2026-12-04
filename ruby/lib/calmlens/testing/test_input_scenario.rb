# frozen_string_literal: true

require_relative 'classification'
require_relative 'test_input_detections'

module CalmLens
  # The scenario checks behind the signed test inputs (test_inputs.rb).
  module TestInputs
    # Checks a test input instance's qualifiers.
    # @api private
    module ScenarioQualifiers
      # The qualifiers a scenario may list for each category: all but those the input type sets.
      ALLOWED = MockClassification::QUALIFIERS.transform_values do |list|
        (list - MockClassification::INPUT_QUALIFIERS).freeze
      end.freeze
      # Why a scenario's qualifier is refused, as the error's `details['reason']`.
      ERRORS = { unknown: 'unknown-qualifier', automatic: 'input-type-qualifier', repeated: 'repeated-qualifier' }.freeze

      module_function

      # Refuses a qualifier that isn't the category's, one the input type sets and a repeated one,
      # each with its own `details['reason']` ({ERRORS}).
      def check(category, qualifier, earlier)
        details = { 'category' => category, 'qualifier' => qualifier }
        if MockClassification::INPUT_QUALIFIERS.include?(qualifier)
          refuse("#{qualifier.inspect} is set by the input type: leave it out", details, :automatic)
        elsif !ALLOWED[category].include?(qualifier)
          refuse("Unknown #{category} qualifier #{qualifier.inspect}: choose from #{ALLOWED[category].join(', ')}",
                 details.merge('allowed' => ALLOWED[category]), :unknown)
        elsif earlier.include?(qualifier)
          refuse("#{qualifier.inspect} is repeated: give each qualifier once", details, :repeated)
        end
      end

      def refuse(message, details, reason)
        raise InvalidArgumentError.new(SdkErrorCodes::INVALID_ARGUMENT, message,
                                       details: details.merge('reason' => ERRORS.fetch(reason)))
      end
    end

    # Checks test input scenarios and writes them as the backend's canonical JSON.
    # @api private
    module Scenario
      ACTIONS = %w[limit age-restrict block].freeze
      REGIONAL_ACTIONS = %w[limit age-restrict block].freeze

      module_function

      # A checked scenario's JSON in the backend's key order. Every string is a validated ASCII token.
      def canonical_json(value)
        case value
        when Hash then "{#{value.map { |key, item| "\"#{key}\":#{canonical_json(item)}" }.join(',')}}"
        when Array then "[#{value.map { |item| canonical_json(item) }.join(',')}]"
        when Float then js_number(value)
        when Integer then value.to_s
        when true then 'true'
        else "\"#{value}\""
        end
      end

      # A score as JavaScript's JSON.stringify writes it: the shortest round-tripping digits, in
      # exponent form below 1e-6, and 0 for -0.
      def js_number(value)
        return '0' if value.zero?

        mantissa, exponent = value.to_s.split('e')
        whole, fraction = mantissa.split('.')
        digits = whole + fraction.to_s
        point = whole.size + exponent.to_i
        stripped = digits.sub(/\A0+/, '')
        point -= digits.size - stripped.size
        digits = stripped.sub(/0+\z/, '')
        if value < 1e-6
          "#{digits[0]}#{".#{digits[1..]}" if digits.size > 1}e#{point - 1}"
        elsif point <= 0 then "0.#{'0' * -point}#{digits}"
        elsif point >= digits.size then digits + ('0' * (point - digits.size))
        else "#{digits[0, point]}.#{digits[point..]}"
        end
      end

      # Checks a scenario and returns it with camelCase String keys in canonical order.
      def validate(input)
        input = fields(input, 'scenario', %w[regionalActions unassessedCategories instances detections review], %w[instances])
        instances = array(input['instances'], 'instances', 128).map { |instance| check_instance(instance) }
        with_action = instances.count { |instance| instance.key?('action') }
        check([0, instances.size].include?(with_action), 'Set an action for every instance or omit all actions')
        checked = {}
        if input.key?('regionalActions')
          checked['regionalActions'] = array(input['regionalActions'], 'regionalActions', REGIONS.size).each_with_object([]) do |item, done|
            item = fields(item, 'regional action', %w[region action], %w[region action])
            check(REGIONS.include?(item['region']) && done.none? { |other| other['region'] == item['region'] },
                  "Regional actions need unique regions from #{REGIONS.join(', ')} (got #{item['region'].inspect})")
            check(REGIONAL_ACTIONS.include?(item['action']), "Regional action must be one of #{REGIONAL_ACTIONS.join(', ')}")
            done << { 'region' => item['region'], 'action' => item['action'] }
          end
        end
        if input.key?('unassessedCategories')
          unassessed = array(input['unassessedCategories'], 'unassessedCategories', MockClassification::CATEGORIES.size)
          unassessed.each_with_index do |category, index|
            check(MockClassification::CATEGORIES.include?(category) && !unassessed[0, index].include?(category) &&
                    instances.none? { |instance| instance['category'] == category },
                  "Unassessed categories must be unique categories without instances (got #{category.inspect})")
          end
          checked['unassessedCategories'] = unassessed
        end
        checked['instances'] = instances
        { 'detections' => Detections, 'review' => Review }.each { |key, part| checked[key] = part.validate(input[key]) if input.key?(key) }
        checked
      end

      def check_instance(instance)
        instance = fields(instance, 'instance', %w[category score action qualifiers uncertain], %w[category])
        category = instance['category']
        allowed = ScenarioQualifiers::ALLOWED[category] if category.is_a?(String)
        check(allowed, "Unknown category #{category.inspect}")
        checked = { 'category' => category }
        if instance.key?('score')
          score = instance['score']
          check(score.is_a?(Numeric) && score.real? && score.to_f.between?(0, 1), 'Score must be a number from 0 to 1')
          checked['score'] = score.to_f
        end
        if instance.key?('action')
          check(ACTIONS.include?(instance['action']), "Action must be one of #{ACTIONS.join(', ')}")
          checked['action'] = instance['action']
        end
        # Without qualifiers an instance has none; the canonical form lists them, so both sign the same.
        qualifiers = array(instance.fetch('qualifiers', []), 'qualifiers', 64)
        qualifiers.each_with_index { |qualifier, index| ScenarioQualifiers.check(category, qualifier, qualifiers[0, index]) }
        checked['qualifiers'] = qualifiers
        if instance.key?('uncertain')
          check(instance['uncertain'] == true && !instance.key?('score'), 'An instance\'s uncertain must be true, without a score')
          checked['uncertain'] = true
        end
        checked
      end

      # A Hash's entries by camelCase key, refusing unknown, duplicate and missing keys.
      def fields(value, name, allowed, required)
        check(value.is_a?(Hash), "A test #{name} must be a Hash (got #{value.class})")
        result = {}
        value.each do |key, item|
          field = Internal.camelize(key) if key.is_a?(String) || key.is_a?(Symbol)
          check(allowed.include?(field), "Unknown test #{name} field #{key.inspect}")
          check(!result.key?(field), "Test #{name} field #{field} is given twice")
          result[field] = item
        end
        missing = required - result.keys
        check(missing.empty?, "A test #{name} needs #{missing.join(', ')}")
        result
      end

      def array(value, name, max)
        check(value.is_a?(Array), "#{name} must be an Array")
        check(value.size <= max, "#{name} has at most #{max} items")
        value.dup
      end

      def check(condition, message) = condition || raise(Internal.invalid(message))
    end

    # Checks a test scenario's `review`: the human review the asset joins the queue for, whatever
    # its decision.
    # @api private
    module Review
      REASONS = %w[sampled uncertain].freeze

      module_function

      def validate(value)
        value = Scenario.fields(value, 'review', %w[reason], %w[reason])
        Scenario.check(REASONS.include?(value['reason']), "Review reason must be one of #{REASONS.join(', ')}")
        { 'reason' => value['reason'] }
      end
    end

    private_constant :Scenario, :ScenarioQualifiers, :Review
  end
end
